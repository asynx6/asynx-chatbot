import { describe, expect, it } from "vitest";
import { addStepPart, appendText, endStepPart, isInternalStep, legacyParts, settleParts } from "../apps/web/src/lib/parts.js";
import type { Message, MessagePart, Step } from "../apps/web/src/lib/types.js";

const step = (id: string, over: Partial<Step> = {}): Step => ({ id, kind: "tool", label: "Running command", detail: "echo hi", status: "running", startedAt: 1_000, ...over });

describe("chat message parts", () => {
  it("keeps text deltas and steps in chronological order", () => {
    let parts: MessagePart[] = [];
    parts = appendText(parts, "Let me look. ");
    parts = appendText(parts, "One moment.");
    parts = addStepPart(parts, step("s1"));
    parts = appendText(parts, "Found it.");
    expect(parts).toEqual([
      { type: "text", text: "Let me look. One moment." },
      { type: "step", step: expect.objectContaining({ id: "s1" }) },
      { type: "text", text: "Found it." },
    ]);
  });

  it("hides internal steps as cards", () => {
    expect(isInternalStep({ kind: "think", label: "Contacting Test" })).toBe(true);
    expect(isInternalStep({ kind: "write", label: "Writing response" })).toBe(true);
    expect(isInternalStep({ kind: "think", label: "Reviewing results" })).toBe(true);
    expect(isInternalStep({ kind: "tool", label: "Reading file" })).toBe(false);
    const parts = addStepPart([], step("s1", { kind: "think", label: "Contacting Test" }));
    expect(parts).toEqual([]);
  });

  it("updates a step in place when it ends, and settles running steps", () => {
    let parts: MessagePart[] = [...appendText([], "Before"), { type: "step", step: step("s1") }];
    parts = endStepPart(parts, "s1", "error", 2_500, "failed detail");
    expect(parts[1]).toMatchObject({ type: "step", step: { id: "s1", status: "error", endedAt: 2_500, detail: "failed detail" } });
    parts = settleParts([{ type: "step", step: step("s2") }, { type: "text", text: "kept" }], "done", 3_000);
    expect(parts[0]).toMatchObject({ type: "step", step: { status: "done", endedAt: 3_000 } });
    expect(parts[1]).toEqual({ type: "text", text: "kept" });
  });

  it("renders old messages without parts from steps and content", () => {
    const old: Pick<Message, "steps" | "content"> = {
      steps: [step("s1", { kind: "think", label: "Contacting Test", status: "done" }), step("s2", { label: "Reading file", status: "done" })],
      content: "Final answer.",
    };
    expect(legacyParts(old)).toEqual([
      { type: "step", step: expect.objectContaining({ id: "s2" }) },
      { type: "text", text: "Final answer." },
    ]);
  });
});
