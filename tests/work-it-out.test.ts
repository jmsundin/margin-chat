import { describe, expect, test } from "bun:test";
import { applyWorkReply, checkBackDue, decisionPageMarkdown, emptyWork, nextStep, optionScore, parseWork, serializeWork, workKindOf } from "../client/src/lib/workItOut";

describe("work it out", () => {
  test("round-trips its Markdown and keeps unknown lines", () => {
    const work = emptyWork("decision", "Should I do the desktop app first or the phone app first?", "weigh");
    work.goal = "Paying users by spring.";
    work.turnsOn = "Sign-ups or daily use.";
    work.suggestions = ["Desktop now, phone fixes in the gaps"];
    work.options = [
      { name: "Desktop first", points: [{ sign: "+", text: "Page already built", weight: 2 }, { sign: "-", text: "Needs a $99 account · one week", weight: 3, ai: true }], givesUp: "Phone stays rough", assumes: "People install from a link", assumeStatus: "holds" },
      { name: "Phone first", points: [], givesUp: "", assumes: "", assumeStatus: "untested", ai: true },
    ];
    work.decision = { decided: "2026-12-29", chose: "Desktop first", because: "Spring needs sign-ups", givesUp: "", test: "Send to 5 people", changeIt: "", checkBack: "2027-01-28" };
    work.extra = ["A line of my own"];
    const text = serializeWork(work);
    expect(text).toContain("- − Needs a $99 account · one week · 3 · AI");
    expect(parseWork(text)).toEqual(work);
  });

  test("problems keep causes", () => {
    const work = emptyWork("problem", "I don't know why sync is slow", "causes");
    work.goal = "Opening takes 6 s";
    work.causes = [{ name: "Big files loaded whole", check: "Open a small doc", status: "holds", ai: true }];
    expect(parseWork(serializeWork(work))).toEqual(work);
    expect(nextStep("problem", "goal")).toBe("causes");
    expect(nextStep("decision", "goal")).toBe("options");
    expect(nextStep("decision", "decide")).toBe("decided");
  });

  test("not work it out text", () => {
    expect(parseWork("Just a note")).toBeNull();
  });

  test("spots choices and problems", () => {
    expect(workKindOf("Should I do the desktop app first or the phone app first?")).toBe("decision");
    expect(workKindOf("I'm torn between Rust and Go for this.")).toBe("decision");
    expect(workKindOf("I don't know why the phone is slow.")).toBe("problem");
    expect(workKindOf("The weather was lovely today.")).toBeNull();
  });

  test("AI replies only add, marked as AI", () => {
    let work = emptyWork("decision", "Desktop or phone?", "options");
    work = applyWorkReply(work, "options", "```json\n{\"options\":[{\"name\":\"Desktop first\",\"fromPage\":true},{\"name\":\"Phone first\"}],\"suggestion\":\"Both, in order\"}\n```");
    expect(work.options.map((option) => [option.name, Boolean(option.ai)])).toEqual([["Desktop first", false], ["Phone first", true]]);
    expect(work.suggestions).toEqual(["Both, in order"]);
    work.options[0].points.push({ sign: "+", text: "Mine", weight: 3 });
    work = applyWorkReply(work, "weigh", JSON.stringify({ options: [{ name: "desktop first", points: [{ sign: "-", text: "Costs $99", weight: 2 }, { sign: "+", text: "Mine", weight: 1 }], givesUp: "Phone time", assumes: "Links work" }], turnsOn: "Sign-ups" }));
    expect(work.options[0].points).toEqual([{ sign: "+", text: "Mine", weight: 3 }, { sign: "-", text: "Costs $99", weight: 2, ai: true }]);
    expect(optionScore(work.options[0])).toEqual({ for: 3, against: 2 });
    expect(work.turnsOn).toBe("Sign-ups");
    expect(applyWorkReply(work, "weigh", "no json here")).toBe(work);
  });

  test("decision in the page and check back", () => {
    const work = emptyWork("decision", "q", "decided");
    work.decision = { decided: "2026-12-29", chose: "Desktop first", because: "b", givesUp: "", test: "t", changeIt: "", checkBack: "2027-01-28" };
    expect(decisionPageMarkdown(work.decision).split("\n")[0]).toContain("Desktop first");
    expect(checkBackDue(work, "2027-01-27")).toBe(false);
    expect(checkBackDue(work, "2027-01-28")).toBe(true);
    work.decision.outcome = "better";
    expect(checkBackDue(work, "2027-02-01")).toBe(false);
  });
});
