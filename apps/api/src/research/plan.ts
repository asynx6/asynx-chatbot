/** The lead's first steps: clarify the question, then split it into sub-questions with search queries. */
import { z } from "zod";
import type { Context } from "../context.js";
import { askJson, createRunContext, today, type Model, type RunContext } from "./model.js";
import type { Mode, Plan } from "./store.js";

/** A specific report title: never the generic "Rencana riset"/"Research plan". */
export function reportTitle(title: string, question: string): string {
  const cleaned = title.trim().replace(/^\s*(rencana\s+riset|research\s+plan)\s*[:\-–—]?\s*/i, "").trim();
  if (cleaned && !/^(rencana\s+riset|research\s+plan|riset|research|report|laporan)$/i.test(cleaned)) return cleaned.slice(0, 140);
  return question.replace(/\s+/g, " ").trim().slice(0, 140) || "Research report";
}

const ClarifySchema = z.object({
  questions: z.array(z.string().min(1).max(300)).max(3),
});

/** Up to three questions that would change the research; empty when the question is already clear. */
export async function clarify(ctx: Context, question: string, mode: Mode, model: Model | undefined, signal: AbortSignal): Promise<string[]> {
  if (!model) return [];
  const run = createRunContext(ctx, { id: "", userId: "", question, mode }, model, signal, () => {});
  const reply = await askJson(run, `Today's date is ${today()}. You screen research questions. Ask up to 3 short questions only when the answers would change the research (scope, place, time, what matters). If the question is already clear, return an empty list. Reply in the question's language.`, question, ClarifySchema);
  return reply.questions.map((q) => q.trim()).filter(Boolean);
}

const PlanSchema = z.object({
  title: z.string().min(1).max(140),
  subQuestions: z.array(z.object({
    question: z.string().min(1).max(400),
    queries: z.array(z.string().min(1).max(200)).min(1).max(4),
    sourceHints: z.string().max(300).default(""),
  })).min(1).max(12),
});

/** Title and sub-questions, trimmed to what the mode's budget can pay for. */
export async function makePlan(run: RunContext): Promise<Plan> {
  const reply = await askJson(run, `Today's date is ${today()}. You lead a research team. Split the question into at most ${run.budget.subQuestions} sub-questions that together answer it. For each, give 1-3 different search engine queries and a short hint on which sources would be best (official, primary, peer-reviewed). Use the question's language, and English queries too when they find better sources. Reply with JSON: {"title": string, "subQuestions": [{"question": string, "queries": string[], "sourceHints": string}]}. The title must be a short, specific report title in the question's language, never "Rencana riset" or "Research plan".`, run.question, PlanSchema);
  const subQuestions = reply.subQuestions.slice(0, run.budget.subQuestions).map((sq, i) => ({
    id: i + 1,
    question: sq.question,
    queries: sq.queries.map((q) => q.trim()).filter(Boolean),
    sourceHints: sq.sourceHints,
  }));
  return { title: reportTitle(reply.title, run.question), subQuestions: subQuestions.map((sq) => ({ ...sq, queries: sq.queries.length ? sq.queries : [sq.question] })) };
}
