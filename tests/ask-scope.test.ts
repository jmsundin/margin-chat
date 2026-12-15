import { describe, expect, test } from "bun:test";
import { askScopeToOpen } from "../client/src/lib/askScope";
import { vaultAnswerMessages } from "../client/src/lib/vaultAnswer";

let counter = 0;
const createId = (prefix: string) => `${prefix}-${++counter}`;

describe("Ask: this document or the whole vault", () => {
  test("⌘J opens the way Ask was last used, or the other way when that one can't be used", () => {
    expect(askScopeToOpen("vault", { note: true, vault: true })).toBe("vault");
    expect(askScopeToOpen("note", { note: true, vault: true })).toBe("note");
    expect(askScopeToOpen("note", { note: false, vault: true })).toBe("vault");
    expect(askScopeToOpen("vault", { note: true, vault: false })).toBe("note");
    expect(askScopeToOpen("note", { note: false, vault: false })).toBeNull();
  });

  test("a follow-up to the vault sends the questions and answers before it, without their old source numbers", () => {
    const messages = vaultAnswerMessages("And in people?", "2026-12-15T00:00:00Z", createId, [
      { question: "Does rapamycin help old mice?", answer: "Yes, lifespan rose about 10% [Vault 1, 3]. See also [Wiki 2]." },
    ]);
    expect(messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(messages[2].content).toBe("Yes, lifespan rose about 10%. See also.");
    expect(messages[3].content).toBe("And in people?");
  });

  test("only the last four turns go along", () => {
    const earlier = Array.from({ length: 6 }, (_, index) => ({ question: `q${index}`, answer: `a${index}` }));
    const messages = vaultAnswerMessages("next", undefined, createId, earlier);
    expect(messages.filter((message) => message.role === "user").map((message) => message.content)).toEqual(["q2", "q3", "q4", "q5", "next"]);
  });
});
