import { randomUUID } from "node:crypto";

/**
 * The shared public topic graph: nodes everyone sees, the children each
 * expansion added, and each person's private trail through it. Nothing here
 * records who added a node or an edge.
 */

const nodeColumns = "id, topic_key, wikidata_id, label, description, source, hidden, created_at";
const iso = (value) => value instanceof Date ? value.toISOString() : String(value);

function mapNode(row, prefix = "") {
  return {
    id: row[`${prefix}id`],
    topicKey: row[`${prefix}topic_key`],
    wikidataId: row[`${prefix}wikidata_id`] ?? null,
    label: row[`${prefix}label`],
    description: row[`${prefix}description`] ?? "",
    source: row[`${prefix}source`],
    hidden: row[`${prefix}hidden`] === true,
    createdAt: iso(row[`${prefix}created_at`]),
  };
}

async function upsertNode(client, { topicKey, wikidataId = null, label, description = "", source }) {
  // An existing node keeps its label; a missing description is filled in.
  const result = await client.query(
    `insert into marginchat_public_graph_nodes (id, topic_key, wikidata_id, label, description, source)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (topic_key) do update
       set description = case when marginchat_public_graph_nodes.description = '' then excluded.description
                              else marginchat_public_graph_nodes.description end,
           wikidata_id = coalesce(marginchat_public_graph_nodes.wikidata_id, excluded.wikidata_id)
     returning ${nodeColumns}`,
    [randomUUID(), topicKey, wikidataId, label, description, source],
  );
  return mapNode(result.rows[0]);
}

export async function upsertPublicGraphNode(client, node) {
  return upsertNode(client, node);
}

/** The visible topic kept under this key, if anyone opened it: a look only, nothing is added. */
export async function findPublicGraphNodeId(client, { topicKey }) {
  const found = await client.query("select id from marginchat_public_graph_nodes where topic_key = $1 and hidden = false", [topicKey]);
  return found.rows[0]?.id ?? null;
}

export async function readPublicGraphNode(client, { id, includeHidden = false }) {
  const found = await client.query(`select ${nodeColumns} from marginchat_public_graph_nodes where id = $1`, [id]);
  if (!found.rowCount) return null;
  const node = mapNode(found.rows[0]);
  if (node.hidden && !includeHidden) return null;
  const hiddenFilter = includeHidden ? "" : "and n.hidden = false";
  const children = await client.query(
    `select e.source as edge_source, e.relation, e.position, n.id as n_id, n.topic_key as n_topic_key, n.wikidata_id as n_wikidata_id,
            n.label as n_label, n.description as n_description, n.source as n_source, n.hidden as n_hidden, n.created_at as n_created_at
       from marginchat_public_graph_edges e
       join marginchat_public_graph_nodes n on n.id = e.child_id
      where e.parent_id = $1 ${hiddenFilter}
      order by e.source, e.position, n.label`,
    [id],
  );
  const parents = await client.query(
    `select e.source as edge_source, e.relation, n.id as n_id, n.topic_key as n_topic_key, n.wikidata_id as n_wikidata_id,
            n.label as n_label, n.description as n_description, n.source as n_source, n.hidden as n_hidden, n.created_at as n_created_at
       from marginchat_public_graph_edges e
       join marginchat_public_graph_nodes n on n.id = e.parent_id
      where e.child_id = $1 ${hiddenFilter}
      order by e.created_at
      limit 12`,
    [id],
  );
  const expansions = await client.query(
    "select source, created_at from marginchat_public_graph_expansions where node_id = $1 order by created_at",
    [id],
  );
  return {
    node,
    children: children.rows.map((row) => ({ ...mapNode(row, "n_"), via: row.edge_source, relation: row.relation ?? "" })),
    parents: parents.rows.map((row) => ({ ...mapNode(row, "n_"), via: row.edge_source, relation: row.relation ?? "" })),
    expansions: expansions.rows.map((row) => ({ source: row.source, createdAt: iso(row.created_at) })),
  };
}

export async function hasPublicGraphExpansion(client, { nodeId, source }) {
  const result = await client.query(
    "select 1 from marginchat_public_graph_expansions where node_id = $1 and source = $2",
    [nodeId, source],
  );
  return result.rowCount > 0;
}

/**
 * Saves one expansion's children, once. When someone else finished expanding the
 * same topic from the same source first, nothing changes and `created` is false.
 */
export async function savePublicGraphExpansion(client, { nodeId, source, children }) {
  await client.query("begin");
  try {
    const claimed = await client.query(
      `insert into marginchat_public_graph_expansions (node_id, source) values ($1, $2)
       on conflict (node_id, source) do nothing returning node_id`,
      [nodeId, source],
    );
    if (!claimed.rowCount) {
      await client.query("rollback");
      return { created: false };
    }
    let position = 0;
    for (const child of children) {
      const saved = await upsertNode(client, child);
      if (saved.id === nodeId) continue;
      await client.query(
        `insert into marginchat_public_graph_edges (parent_id, child_id, source, relation, position)
         values ($1, $2, $3, $4, $5)
         on conflict (parent_id, source, child_id) do nothing`,
        [nodeId, saved.id, source, String(child.relation ?? "").slice(0, 80), position++],
      );
    }
    await client.query("commit");
    return { created: true };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  }
}

const likePattern = (text) => `%${text.replace(/[\\%_]/gu, (match) => `\\${match}`)}%`;

export async function searchPublicGraphNodes(client, { query, limit = 8 }) {
  const result = await client.query(
    `select ${nodeColumns} from marginchat_public_graph_nodes
      where hidden = false and label ilike $1
      order by (lower(label) = lower($2)) desc, char_length(label), label
      limit $3`,
    [likePattern(query), query, limit],
  );
  return result.rows.map((row) => mapNode(row));
}

/** Which of these Wikidata IDs belong to topics an admin hid, so search doesn't offer them again. */
export async function listHiddenPublicGraphWikidataIds(client, { wikidataIds }) {
  const ids = [...new Set(wikidataIds.filter((id) => typeof id === "string" && id))].slice(0, 50);
  if (!ids.length) return [];
  const result = await client.query(
    "select wikidata_id from marginchat_public_graph_nodes where hidden = true and wikidata_id = any($1::text[])",
    [ids],
  );
  return result.rows.map((row) => row.wikidata_id);
}

/** Topics someone expanded lately, newest first, for the empty Public screen. */
export async function listRecentPublicGraphExpansions(client, { limit = 12 }) {
  const result = await client.query(
    `select ${nodeColumns.split(", ").map((column) => `n.${column}`).join(", ")}, max(x.created_at) as expanded_at
       from marginchat_public_graph_expansions x
       join marginchat_public_graph_nodes n on n.id = x.node_id
      where n.hidden = false
      group by n.id
      order by expanded_at desc
      limit $1`,
    [limit],
  );
  return result.rows.map((row) => ({ ...mapNode(row), expandedAt: iso(row.expanded_at) }));
}

export async function setPublicGraphNodeHidden(client, { id, hidden }) {
  const result = await client.query(
    `update marginchat_public_graph_nodes set hidden = $2 where id = $1 returning ${nodeColumns}`,
    [id, hidden],
  );
  return result.rowCount ? mapNode(result.rows[0]) : null;
}

const TRAIL_KEEP = 2_000;

export async function recordPublicGraphTrail(client, { userId, nodeId, action, source = null }) {
  const result = await client.query(
    `insert into marginchat_public_graph_trail (user_id, node_id, action, source)
     select $1, id, $3, $4 from marginchat_public_graph_nodes where id = $2
     returning id, visited_at`,
    [userId, nodeId, action, source],
  );
  if (!result.rowCount) return null;
  // Now and then, keep only each person's most recent steps.
  if (Number(result.rows[0].id) % 50 === 0) {
    await client.query(
      `delete from marginchat_public_graph_trail where user_id = $1 and id not in (
         select id from marginchat_public_graph_trail where user_id = $1 order by visited_at desc, id desc limit ${TRAIL_KEEP})`,
      [userId],
    );
  }
  return { visitedAt: iso(result.rows[0].visited_at) };
}

export async function readPublicGraphTrail(client, { userId, limit = 200 }) {
  const result = await client.query(
    `select t.action, t.source as step_source, t.visited_at, ${nodeColumns.split(", ").map((column) => `n.${column} as n_${column}`).join(", ")}
       from marginchat_public_graph_trail t
       join marginchat_public_graph_nodes n on n.id = t.node_id
      where t.user_id = $1 and n.hidden = false
      order by t.visited_at desc, t.id desc
      limit $2`,
    [userId, limit],
  );
  return result.rows.map((row) => ({
    action: row.action, source: row.step_source ?? null, visitedAt: iso(row.visited_at), node: mapNode(row, "n_"),
  }));
}

export async function clearPublicGraphTrail(client, { userId }) {
  await client.query("delete from marginchat_public_graph_trail where user_id = $1", [userId]);
}

/*
 * Public roadmaps: ordered courses through public topics that everyone sees.
 * `stages` is [{ title, steps: [{ nodeId, optional }] }]; nothing records who made one.
 */

const roadmapColumns = "id, title, made_by, stages, step_count, hidden, created_at";

function mapRoadmap(row) {
  const stages = typeof row.stages === "string" ? JSON.parse(row.stages) : row.stages;
  return {
    id: row.id, title: row.title, madeBy: row.made_by, stages: Array.isArray(stages) ? stages : [],
    stepCount: Number(row.step_count), hidden: row.hidden === true, createdAt: iso(row.created_at),
  };
}

/** Public topics by id, leaving out hidden ones unless asked. */
export async function readPublicGraphNodes(client, { ids, includeHidden = false }) {
  const unique = [...new Set(ids.filter((id) => typeof id === "string"))].slice(0, 200);
  if (!unique.length) return [];
  const result = await client.query(
    `select ${nodeColumns} from marginchat_public_graph_nodes where id = any($1::uuid[]) ${includeHidden ? "" : "and hidden = false"}`,
    [unique],
  );
  return result.rows.map((row) => mapNode(row));
}

/**
 * Saves a roadmap. Each step names a topic already in the graph (`nodeId`) or a topic to add
 * (`node`, as for an expansion), so an AI draft and its new topics are saved together.
 */
export async function savePublicGraphRoadmap(client, { title, madeBy, stages }) {
  await client.query("begin");
  try {
    const saved = [];
    const seen = new Set();
    for (const stage of stages) {
      const steps = [];
      for (const step of stage.steps) {
        const nodeId = step.nodeId ?? (await upsertNode(client, step.node)).id;
        if (seen.has(nodeId)) continue;
        seen.add(nodeId);
        steps.push({ nodeId, optional: step.optional === true });
      }
      if (steps.length) saved.push({ title: stage.title, steps });
    }
    const count = saved.reduce((sum, stage) => sum + stage.steps.length, 0);
    const result = await client.query(
      `insert into marginchat_public_graph_roadmaps (id, title, made_by, stages, step_count)
       values ($1, $2, $3, $4::jsonb, $5) returning ${roadmapColumns}`,
      [randomUUID(), title, madeBy, JSON.stringify(saved), count],
    );
    await client.query("commit");
    return mapRoadmap(result.rows[0]);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  }
}

export async function readPublicGraphRoadmap(client, { id, includeHidden = false }) {
  const result = await client.query(`select ${roadmapColumns} from marginchat_public_graph_roadmaps where id = $1`, [id]);
  if (!result.rowCount) return null;
  const roadmap = mapRoadmap(result.rows[0]);
  if (roadmap.hidden && !includeHidden) return null;
  return roadmap;
}

/** Roadmaps made in Public, newest first. */
export async function listPublicGraphRoadmaps(client, { limit = 60 }) {
  const result = await client.query(
    `select ${roadmapColumns} from marginchat_public_graph_roadmaps where hidden = false order by created_at desc limit $1`,
    [limit],
  );
  return result.rows.map((row) => mapRoadmap(row));
}

export async function setPublicGraphRoadmapHidden(client, { id, hidden }) {
  const result = await client.query(
    `update marginchat_public_graph_roadmaps set hidden = $2 where id = $1 returning ${roadmapColumns}`,
    [id, hidden],
  );
  return result.rowCount ? mapRoadmap(result.rows[0]) : null;
}

/** A topic's kept summary and AI lesson, or null when neither was made yet. */
export async function readPublicGraphLesson(client, { nodeId }) {
  const result = await client.query("select summary, body, updated_at from marginchat_public_graph_lessons where node_id = $1", [nodeId]);
  return result.rowCount ? { summary: result.rows[0].summary ?? "", body: result.rows[0].body ?? "", updatedAt: iso(result.rows[0].updated_at) } : null;
}

/** Keeps a summary or a lesson. A lesson is written once: a second one never replaces the first. */
export async function savePublicGraphLesson(client, { nodeId, summary, body }) {
  await client.query(
    `insert into marginchat_public_graph_lessons (node_id, summary, body) values ($1, $2, $3)
     on conflict (node_id) do update
       set summary = case when marginchat_public_graph_lessons.summary = '' then excluded.summary else marginchat_public_graph_lessons.summary end,
           body = case when marginchat_public_graph_lessons.body = '' then excluded.body else marginchat_public_graph_lessons.body end,
           updated_at = now()`,
    [nodeId, summary ?? "", body ?? ""],
  );
  return readPublicGraphLesson(client, { nodeId });
}
