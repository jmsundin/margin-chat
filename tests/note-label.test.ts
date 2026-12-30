import { describe, expect, test } from "bun:test";
import { plainNoteLine } from "../client/src/lib/noteLabel";

describe("plainNoteLine", () => {
  test("drops Markdown marks from a note's first line", () => {
    expect(plainNoteLine("- **The logic holds:** one $2,000/month client equals 100 …")).toBe("The logic holds: one $2,000/month client equals 100 …");
    expect(plainNoteLine("\n## A clearer next step 2\nUse a short weekly reflection.")).toBe("A clearer next step 2");
    expect(plainNoteLine("1. See [[Pricing|my pricing]] and [the post](https://x.test) with `code` and _this_")).toBe("See my pricing and the post with code and this");
    expect(plainNoteLine("- [ ] ~~old~~ task")).toBe("old task");
  });
  test("keeps ordinary words, snake_case and maths as they are", () => {
    expect(plainNoteLine("Use snake_case names, 2 * 3 * 4")).toBe("Use snake_case names, 2 * 3 * 4");
    expect(plainNoteLine("x".repeat(200), 10)).toBe("x".repeat(10));
  });
});
