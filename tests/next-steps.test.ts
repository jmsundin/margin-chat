import { describe, expect, test } from "bun:test";
import {
  addPieceBefore, addStepAfter, countSteps, currentStep, emptySteps, parseStepReply, parseSteps, removeStep, renameStep,
  serializeSteps, setStepDone, stepAskPrompt, stepAt, stepTrail,
} from "../client/src/lib/nextSteps";

const sample = `Next steps: Call the med spa

- [x] Walk for 2 minutes
  - [ ] Say out loud why you're calling
    - [ ] Write your first sentence
  - [ ] Practice the call with AI
- [ ] Call any store first

Some note I wrote`;

describe("next steps", () => {
  test("reads and writes the nested task list unchanged", () => {
    const plan = parseSteps(sample)!;
    expect(plan.goal).toBe("Call the med spa");
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[0].done).toBe(true);
    expect(plan.steps[0].children.map((child) => child.text)).toEqual(["Say out loud why you're calling", "Practice the call with AI"]);
    expect(plan.extra).toEqual(["Some note I wrote"]);
    expect(serializeSteps(plan)).toBe(sample);
    expect(parseSteps("Just a page")).toBeNull();
  });

  test("an empty plan is just the goal", () => {
    expect(serializeSteps(emptySteps("Call the med spa"))).toBe("Next steps: Call the med spa");
    expect(parseSteps("Next steps: Call the med spa")!.steps).toEqual([]);
  });

  test("the step to do now is the first not done, in the order you'd do them", () => {
    const plan = parseSteps(sample)!;
    expect(currentStep(plan)).toEqual([0, 0]);
    const done = setStepDone(setStepDone(setStepDone(plan, [0, 0], true), [0, 0, 0], true), [0, 1], true);
    expect(currentStep(done)).toEqual([1]);
    expect(currentStep(setStepDone(done, [1], true))).toBeNull();
    expect(countSteps(plan)).toEqual({ done: 1, total: 5 });
  });

  test("keeping a suggestion adds the step after the selected one", () => {
    const { plan, path } = addStepAfter(parseSteps(sample)!, [1], "Look up the number");
    expect(path).toEqual([1, 0]);
    expect(stepAt(plan, path)!.text).toBe("Look up the number");
    expect(stepTrail(plan, path)).toEqual(["Call the med spa", "Call any store first", "Look up the number"]);
    expect(addStepAfter(emptySteps("Goal"), [], "First").path).toEqual([0]);
  });

  test("smaller pieces go in front of the step, in the order kept", () => {
    let plan = parseSteps(sample)!;
    const first = addPieceBefore(plan, [1], "Pick a store");
    plan = first.plan;
    expect(stepAt(plan, first.step)!.text).toBe("Call any store first");
    const second = addPieceBefore(plan, first.step, "Look up its number");
    plan = second.plan;
    expect(stepTrail(plan, second.step)).toEqual(["Call the med spa", "Pick a store", "Look up its number", "Call any store first"]);
    expect(currentStep(setStepDone(setStepDone(setStepDone(plan, [0, 0], true), [0, 0, 0], true), [0, 1], true))).toEqual([1]);
  });

  test("removing a step keeps what came after it", () => {
    const plan = removeStep(parseSteps(sample)!, [0]);
    expect(plan.steps.map((step) => step.text)).toEqual(["Say out loud why you're calling", "Practice the call with AI", "Call any store first"]);
    expect(renameStep(plan, [], "Book a consult").goal).toBe("Book a consult");
  });

  test("the prompt carries the chain as data, and replies are read as steps", () => {
    const plan = parseSteps(sample)!;
    const prompt = stepAskPrompt("smaller", plan, [0, 0], { stopping: "I don't know what to say" });
    expect(prompt).toContain("almost silly");
    expect(prompt).toContain('"stepsSoFar":["Walk for 2 minutes","Say out loud why you\'re calling"]');
    expect(prompt).toContain("whatsStoppingMe");
    expect(parseStepReply('```json\n{"steps": ["Open the notes app", "Write one line", "open the notes app"]}\n```')).toEqual(["Open the notes app", "Write one line"]);
    expect(parseStepReply("- Walk outside\n- Say it out loud", ["walk outside"])).toEqual(["Say it out loud"]);
    expect(parseStepReply("Sorry")).toEqual([]);
  });
});
