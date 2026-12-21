import { z } from "zod";
import { body, route } from "@/lib/api";
import { answerQuestion } from "@/server/application/question-service";

export const POST = route<{ id: string }>(async (req, { userId, params }) => {
  const b = await body(req, z.object({ action: z.enum(["confirm", "reject", "refine", "skip"]), answer: z.string().max(2000).nullable().optional() }));
  return answerQuestion(userId, params.id, b.action, b.answer);
});
