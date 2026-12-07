import { describe, expect, test } from "bun:test";
import { createChildConversation, createMainConversation } from "../client/src/initialState";
import { alikeParents, arrangeByMeaning, boxClusters, clusterHub, layoutClusterBox, radialCluster } from "../client/src/lib/canvasClusters";
import { layoutCanvasGroupBoxes } from "../client/src/lib/canvasGroupBoxes";
import type { ConversationGraphNodePlacement } from "../client/src/lib/conversationGraph";
import type { Conversation, ConversationGroup } from "../client/src/types";

/** a* documents are alike, b* documents are alike, c is alike to nothing. a1 is most like the other a's. */
const sim = (x: string, y: string) => {
  if (x[0] !== y[0] || x[0] === "c") return 0.05;
  if (x === "a1" || y === "a1") return 0.8;
  if ((x === "a4" && y === "a5") || (x === "a5" && y === "a4")) return 0.95;
  return 0.6;
};

function vault() {
  const conversations: Record<string, Conversation> = {};
  const root = createMainConversation({ id: "root" });
  const kid = createChildConversation({ id: "kid", parentConversation: root });
  const grandkid = createChildConversation({ id: "grandkid", parentConversation: kid });
  root.childIds.push(kid.id); kid.childIds.push(grandkid.id);
  for (const c of [root, kid, grandkid]) conversations[c.id] = c;
  for (const id of ["a1", "a2", "a3", "a4", "a5", "b1", "b2", "b3", "c"]) conversations[id] = createMainConversation({ id });
  return conversations;
}
const ids = ["root", "kid", "grandkid", "a1", "a2", "a3", "a4", "a5", "b1", "b2", "b3", "c"];

describe("Canvas clusters", () => {
  test("a family keeps its real parents; alike documents gather round the one most like the rest", () => {
    const clusters = boxClusters(ids, vault(), sim);
    const family = clusters.find((c) => c.kind === "family")!;
    expect(family.hubId).toBe("root");
    expect(family.parentOf.get("kid")).toBe("root");
    expect(family.parentOf.get("grandkid")).toBe("kid");
    const a = clusters.find((c) => c.ids.includes("a2"))!;
    expect(a.kind).toBe("alike");
    expect(a.hubId).toBe("a1");
    expect(clusterHub(["a2", "a3", "a1"], sim)).toBe("a1");
    expect(clusters.find((c) => c.kind === "loose")?.ids).toEqual(["c"]);
  });

  test("a member much more like another member hangs off it instead of the parent", () => {
    const parents = alikeParents(["a1", "a2", "a3", "a4", "a5"], "a1", sim);
    // a4 and a5 are far more alike to each other (0.95) than to a1 (0.8): one hangs off the other.
    expect(parents.get("a5") === "a4" || parents.get("a4") === "a5").toBe(true);
    expect(parents.get("a2")).toBe("a1");
  });

  test("the parent sits in the middle, children around it, grandchildren further out, nothing overlapping", () => {
    const points = radialCluster({ kind: "alike", hubId: "h", ids: ["h", "x", "y", "z", "w", "x1"], parentOf: new Map([["x", "h"], ["y", "h"], ["z", "h"], ["w", "h"], ["x1", "x"]]) });
    expect(points.get("h")).toEqual({ x: 0, y: 0 });
    const r = (id: string) => Math.hypot(points.get(id)!.x, points.get(id)!.y);
    for (const id of ["x", "y", "z", "w"]) expect(r(id)).toBeGreaterThan(1);
    expect(r("x1")).toBeGreaterThan(r("x"));
    const all = [...points.values()];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++)
      expect(Math.abs(all[i].x - all[j].x) >= 1 || Math.abs(all[i].y - all[j].y) >= 1).toBe(true);
  });

  test("clusters never overlap each other in a box, and every document gets a cell", () => {
    const layout = layoutClusterBox(ids, vault(), 0.5, { similarity: sim });
    expect([...layout.cells.keys()].sort()).toEqual([...ids].sort());
    const frames = layout.clusters;
    for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) {
      const a = frames[i], b = frames[j];
      const apart = a.column + a.columns <= b.column || b.column + b.columns <= a.column || a.row + a.rows <= b.row || b.row + b.rows <= a.row;
      expect(apart).toBe(true);
    }
    expect(layoutClusterBox(ids, vault(), 0.5, { similarity: sim }).cells).toEqual(layout.cells);
  });

  test("Canvas boxes with clusters on carry each cluster's parent links, and no two cards overlap", () => {
    const conversations = vault();
    const groups: Record<string, ConversationGroup> = { g: { id: "g", name: "G", color: "#0f766e", collapsed: false, conversationIds: ids } };
    const nodes = ids.map((id, at) => ({ conversationId: id, x: at * 10, y: 0, width: 200, height: 60 }) as ConversationGraphNodePlacement);
    const { boxes, nodes: placed } = layoutCanvasGroupBoxes({ nodes, conversations, groups, similarity: sim, clusters: true });
    const alike = boxes[0].blocks!.find((block) => block.hubId === "a1")!;
    expect(alike.kind).toBe("alike");
    expect(alike.parents).toContainEqual(["a1", "a2"]);
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i], b = placed[j];
      const apart = a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;
      expect(apart).toBe(true);
    }
  });
});

test("clusters alike in meaning sit nearer each other than unlike ones, without touching", () => {
  // a and b are cousins, c and d are cousins; the two pairs are far apart in meaning.
  const pair = (x: string, y: string) => [x, y].sort().join("");
  const close = new Set(["ab", "cd"]);
  const similarity = (x: string, y: string) => close.has(pair(x[0], y[0])) ? 0.8 : x[0] === y[0] ? 0.9 : 0.1;
  const frames = [0, 1, 2, 3].map((at) => ({ x: at * 4, y: 0, w: 3, h: 3 }));
  arrangeByMeaning(frames, [["a1"], ["c1"], ["b1"], ["d1"]], similarity, { gap: 1, farGap: 4 });
  const centre = (at: number) => ({ x: frames[at].x + 1.5, y: frames[at].y + 1.5 });
  const distance = (i: number, j: number) => Math.hypot(centre(i).x - centre(j).x, centre(i).y - centre(j).y);
  expect(distance(0, 2)).toBeLessThan(distance(0, 1));
  expect(distance(1, 3)).toBeLessThan(distance(1, 2));
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    const apart = Math.abs(frames[i].x - frames[j].x) >= 3 + 1 - 1e-6 || Math.abs(frames[i].y - frames[j].y) >= 3 + 1 - 1e-6;
    expect(apart).toBe(true);
  }
});
