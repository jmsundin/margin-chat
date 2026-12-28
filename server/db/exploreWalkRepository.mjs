/** Saved walks through Wikipedia (migration 0044). Every query is scoped to the owner. */

const meta = (row) => ({
  id: row.id, title: row.title, summary: row.summary ?? {},
  createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
});

/** The owner's walks without their maps, most recently changed first. */
export async function listExploreWalks(client, { userId, limit = 100 }) {
  const result = await client.query(
    "select id, title, summary, created_at, updated_at from marginchat_explore_walks where user_id = $1 order by updated_at desc, id limit $2",
    [userId, limit],
  );
  return result.rows.map(meta);
}

export async function countExploreWalks(client, { userId }) {
  const result = await client.query("select count(*)::int as count from marginchat_explore_walks where user_id = $1", [userId]);
  return result.rows[0]?.count ?? 0;
}

/** One walk with its map, or null when it is not this owner's. */
export async function readExploreWalk(client, { userId, id }) {
  const result = await client.query(
    "select id, title, summary, walk, created_at, updated_at from marginchat_explore_walks where user_id = $1 and id = $2",
    [userId, id],
  );
  return result.rows[0] ? { ...meta(result.rows[0]), walk: result.rows[0].walk } : null;
}

export async function createExploreWalk(client, { userId, id, title, summary, walk }) {
  const result = await client.query(
    `insert into marginchat_explore_walks (id, user_id, title, summary, walk) values ($1, $2, $3, $4::jsonb, $5::jsonb)
     returning id, title, summary, created_at, updated_at`,
    [id, userId, title, JSON.stringify(summary), JSON.stringify(walk)],
  );
  return meta(result.rows[0]);
}

/** Replaces a walk's title, summary and map. Returns null when it is not this owner's. */
export async function updateExploreWalk(client, { userId, id, title, summary, walk }) {
  const result = await client.query(
    `update marginchat_explore_walks set title = $3, summary = $4::jsonb, walk = $5::jsonb, updated_at = now()
     where user_id = $1 and id = $2 returning id, title, summary, created_at, updated_at`,
    [userId, id, title, JSON.stringify(summary), JSON.stringify(walk)],
  );
  return result.rows[0] ? meta(result.rows[0]) : null;
}

/** Deletes one walk. Returns whether there was one to delete. */
export async function deleteExploreWalk(client, { userId, id }) {
  const result = await client.query("delete from marginchat_explore_walks where user_id = $1 and id = $2 returning id", [userId, id]);
  return result.rows.length > 0;
}

/** Every walk with its map, for the account download. */
export async function exportExploreWalks(client, { userId }) {
  const result = await client.query(
    "select id, title, summary, walk, created_at, updated_at from marginchat_explore_walks where user_id = $1 order by created_at, id",
    [userId],
  );
  return result.rows.map((row) => ({ ...meta(row), walk: row.walk }));
}
