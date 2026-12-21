/** Gap-analysis follow-up questions: confirm / reject / refine → Master Career Profile. */
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { upsertSkill } from "./profile-service";

export type AnswerAction = "confirm" | "reject" | "refine" | "skip";

export async function listQuestions(userId: string, status: "open" | "all" = "open") {
  const where = status === "open" ? and(eq(schema.gapQuestions.userId, userId), eq(schema.gapQuestions.status, "open")) : eq(schema.gapQuestions.userId, userId);
  return db().select().from(schema.gapQuestions).where(where).orderBy(desc(schema.gapQuestions.createdAt)).limit(300);
}

export async function answerQuestion(userId: string, questionId: string, action: AnswerAction, answer?: string | null) {
  const q = await db().query.gapQuestions.findFirst({ where: and(eq(schema.gapQuestions.userId, userId), eq(schema.gapQuestions.id, questionId)) });
  if (!q) throw new Error("Question not found");
  if (action === "refine" && !answer?.trim()) throw new Error("Describe your experience to refine the answer");

  let resultingSkillId: string | null = null;
  if (action === "confirm" || action === "refine") {
    const skill = await upsertSkill(userId, {
      name: q.skillName,
      status: "confirmed",
      source: "user_answer",
      sourceRef: q.id,
      evidence: answer?.trim() || q.proposedCvText || `Confirmed for requirement: ${q.requirementText}`,
    });
    resultingSkillId = skill.id;
  } else if (action === "reject") {
    const skill = await upsertSkill(userId, { name: q.skillName, status: "rejected", source: "user_answer", sourceRef: q.id, evidence: answer?.trim() || "Candidate does not have this competence" });
    resultingSkillId = skill.id;
  }

  const status = action === "confirm" ? "confirmed" : action === "reject" ? "rejected" : action === "refine" ? "refined" : "skipped";
  await db().update(schema.gapQuestions).set({ status, answer: answer?.trim() || null, answeredAt: new Date(), resultingSkillId }).where(eq(schema.gapQuestions.id, q.id));

  // Resolve identical open questions raised by other offers.
  if (action !== "skip") {
    await db()
      .update(schema.gapQuestions)
      .set({ status, answer: answer?.trim() || null, answeredAt: new Date(), resultingSkillId })
      .where(and(eq(schema.gapQuestions.userId, userId), eq(schema.gapQuestions.skillKey, q.skillKey), eq(schema.gapQuestions.status, "open")));
  }
  // Refresh open-question counters on cards.
  await db().execute(sql`update jobs j set open_questions = (select count(*) from gap_questions g where g.job_id = j.id and g.status = 'open') where j.user_id = ${userId}`);
  return { status, resultingSkillId };
}
