import { describe, expect, test } from "bun:test";
import { filterSlashCommands, findSlashQuery, slashSnippet, withLinePrefix } from "../client/src/lib/slashCommands";
import { askAIQuickAction } from "../client/src/lib/askAIQuickActions";

describe("slash commands", () => {
  test("a / opens only at a line start or after a space", () => {
    expect(findSlashQuery("/")).toEqual({ start: 0, query: "" });
    expect(findSlashQuery("/ai")).toEqual({ start: 0, query: "ai" });
    expect(findSlashQuery("Shopping /h2")).toEqual({ start: 9, query: "h2" });
    expect(findSlashQuery("and/or")).toBeNull();
    expect(findSlashQuery("https://example.com/path")).toBeNull();
    expect(findSlashQuery("12/25")).toBeNull();
    expect(findSlashQuery("/ai ")).toBeNull();
    expect(findSlashQuery("/usr/bin")).toBeNull();
  });

  test("search puts exact names first and hides AI where it can't run", () => {
    expect(filterSlashCommands("ai")[0].id).toBe("ai");
    expect(filterSlashCommands("h2")[0].id).toBe("h2");
    expect(filterSlashCommands("sum")[0].id).toBe("summarize");
    expect(filterSlashCommands("todo")[0].id).toBe("todo");
    expect(filterSlashCommands("math")[0].id).toBe("equation");
    expect(filterSlashCommands("zzzq")).toEqual([]);
    expect(filterSlashCommands("", { ai: false }).some((command) => command.needsAI)).toBe(false);
    expect(filterSlashCommands("").length).toBeGreaterThan(10);
  });

  test("line commands swap the line's marker and keep its text", () => {
    expect(withLinePrefix("Groceries", "## ").text).toBe("## Groceries");
    expect(withLinePrefix("# Groceries", "- ").text).toBe("- Groceries");
    expect(withLinePrefix("  - milk", "- [ ] ").text).toBe("  - [ ] milk");
    expect(withLinePrefix("1. eggs", "> ").text).toBe("> eggs");
    expect(withLinePrefix("", "1. ").text).toBe("1. ");
  });

  test("block snippets put the caret inside", () => {
    const code = slashSnippet("code")!;
    expect(code.text.slice(0, code.caret)).toBe("```\n");
    const table = slashSnippet("table")!;
    expect(table.text.slice(0, table.caret)).toBe("| Column 1");
  });

  test("every AI quick ask has a prompt on any page", () => {
    for (const id of ["explain", "summarize", "continue", "quiz"] as const) {
      expect(askAIQuickAction(id, { title: "Sleep", contents: [] }).prompt).toBeTruthy();
      expect(askAIQuickAction(id, { title: "Sleep", contents: ["lots of words here ".repeat(10)] }).prompt).toBeTruthy();
    }
  });
});
