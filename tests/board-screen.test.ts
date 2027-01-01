import { describe, expect, test } from "bun:test";
import { anyOverlap, boardClearance, boardClearanceBottom, rowFits } from "../client/src/lib/boardScreen";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

describe("board screen clearance", () => {
  const board = box(0, 0, 1440, 810);
  test("buttons on each top corner push the board's row in from that side", () => {
    const room = boardClearance(board, [box(10, 15, 36, 36), box(126, 15, 36, 36), box(1270, 19, 89, 30), box(1400, 20, 24, 28)]);
    expect(room).toEqual({ left: 174, right: 182 });
  });
  test("buttons below the top band or outside the board leave it alone", () => {
    expect(boardClearance(board, [box(10, 400, 36, 36), box(1500, 10, 30, 30), box(50, 10, 0, 0)])).toEqual({ left: 0, right: 0 });
  });
  test("a row dropped below the buttons starts under their lowest edge", () => {
    expect(boardClearanceBottom(board, [box(10, 15, 36, 36), box(1270, 19, 89, 30)])).toBe(57);
  });
  test("overlap and fit", () => {
    expect(anyOverlap([box(0, 0, 10, 10), box(20, 0, 10, 10)])).toBe(false);
    expect(anyOverlap([box(0, 0, 30, 10), box(20, 0, 10, 10)])).toBe(true);
    const parts = { left: 36, middle: 550, right: 248 };
    expect(rowFits(1440, { left: 174, right: 182 }, parts)).toBe(true);
    expect(rowFits(1100, { left: 174, right: 182 }, parts)).toBe(false);
  });
});
