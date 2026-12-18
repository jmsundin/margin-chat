import { describe, expect, test } from "bun:test";
import { PULL_SYNC_HINT_USES, pullSyncCount, shouldShowPullSyncHint } from "../client/src/lib/pullSyncHint";

const storage = (value: string | null) => ({ getItem: () => value });

describe("pull to sync hint", () => {
  test("counts stored pulls, treating missing or bad values as none", () => {
    expect(pullSyncCount(storage(null))).toBe(0);
    expect(pullSyncCount(storage("nope"))).toBe(0);
    expect(pullSyncCount(storage("-2"))).toBe(0);
    expect(pullSyncCount(storage("2"))).toBe(2);
    expect(pullSyncCount(null)).toBe(0);
  });

  test("shows until the person has pulled to sync a few times", () => {
    expect(shouldShowPullSyncHint(0)).toBe(true);
    expect(shouldShowPullSyncHint(PULL_SYNC_HINT_USES - 1)).toBe(true);
    expect(shouldShowPullSyncHint(PULL_SYNC_HINT_USES)).toBe(false);
  });
});
