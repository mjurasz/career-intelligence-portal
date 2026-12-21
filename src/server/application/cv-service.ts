/**
 * CV Tailoring, comparison and versioning.
 * The base (original) CV is immutable; each job version stores a list of change operations with a
 * status. The rendered CV = base + accepted changes. Every regeneration/restore creates a new version.
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, schema } from "@/server/infrastructure/db/client";
import { errorMessage, recordEvent } from "@/server/infrastructure/logger";
import { tailorCv } from "@/server/ai/modules";
import { CV_TAILORING } from "@/server/ai/prompts";
import { applyChanges, cvToMarkdown, cvToPlainText, validateChange, type FactCorpus } from "@/server/domain/cv";
import type { CvChange, CvDocument, ExperienceEntry, ProfileEntryData } from "@/server/domain/types";
import { renderDocx } from "@/server/infrastructure/export/docx";
import { renderPdf } from "@/server/infrastructure/export/pdf";
import type { TemplateId } from "@/server/infrastructure/export/templates";
import { getPreferences } from "./preference-service";

async function latestBase(userId: string) {
  const [row] = await db().select().from(schema.cvVersions).where(and(eq(schema.cvVersions.userId, userId), isNull(schema.cvVersions.jobId))).orderBy(desc(schema.cvVersions.versionNumber)).limit(1);
  return row ?? null;
}

/** Everything the validator accepts as verified truth. */
export async function buildFactCorpus(userId: string, base: CvDocument, gapSkillNames: string[]): Promise<FactCorpus & { factsText: string }> {
  const [docs, skillRows, entries, answers] = await Promise.all([
    db().select({ text: schema.documents.extractedText }).from(schema.documents).where(eq(schema.documents.userId, userId)),
    db().select().from(schema.skills).where(eq(schema.skills.userId, userId)),
    db().select().from(schema.profileEntries).where(eq(schema.profileEntries.userId, userId)),
    db().select().from(schema.gapQuestions).where(eq(schema.gapQuestions.userId, userId)),
  ]);
  const verified = skillRows.filter((s) => s.status === "confirmed" || s.status === "document");
  const entryText = entries
    .map((e) => e.data as ProfileEntryData)
    .map((d) => (d.kind === "experience" ? [(d as ExperienceEntry).title, d.company, ...d.responsibilities, ...d.achievements, ...d.technologies, ...d.industries].join("\n") : JSON.stringify(d)))
    .join("\n");
  const answerText = answers.filter((a) => a.status === "confirmed" || a.status === "refined").map((a) => `${a.skillName}: ${a.answer ?? a.proposedCvText ?? ""}`).join("\n");
  const original = [cvToPlainText(base), ...docs.map((d) => d.text)].join("\n");
  const originalLower = original.toLowerCase();
  const forbidden = [
    ...skillRows.filter((s) => s.status === "inferred" || s.status === "unconfirmed" || s.status === "rejected").map((s) => s.name),
    ...gapSkillNames,
  ].filter((name) => !verified.some((v) => v.name.toLowerCase() === name.toLowerCase()) && !originalLower.includes(name.toLowerCase()));
  const factsText = [
    "Skills (verified): " + verified.map((s) => `${s.name}${s.evidence ? ` [${s.evidence.slice(0, 120)}]` : ""}`).join("; "),
    "Profile entries:\n" + entryText,
  ].join("\n\n");
  return { text: [original, factsText, answerText].join("\n"), forbiddenSkills: [...new Set(forbidden)], factsText };
}

function beforeText(base: CvDocument, c: { op: string; sectionId: string | null; itemId: string | null; bulletId: string | null }): string | null {
  if (c.op === "replace_headline") return base.header.headline ?? null;
  const s = base.sections.find((x) => x.id === c.sectionId);
  const i = s?.items.find((x) => x.id === c.itemId);
  if (c.op === "replace_section_text") return (i ? i.text : s?.text) ?? null;
  if (c.op === "replace_bullet" || c.op === "remove_bullet") return i?.bullets.find((b) => b.id === c.bulletId)?.text ?? null;
  return null;
}

export async function tailorForJob(userId: string, jobId: string, opts: { restrictToSectionId?: string | null; fromVersionId?: string | null } = {}) {
  const job = await db().query.jobs.findFirst({ where: and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, jobId)) });
  if (!job) throw new Error("Job not found");
  const baseRow = await latestBase(userId);
  if (!baseRow) {
    await db().update(schema.jobs).set({ cvStatus: "failed", analysisError: "No structured base CV – analyse your profile documents first" }).where(eq(schema.jobs.id, jobId));
    throw new Error("No structured base CV – analyse your profile documents first");
  }
  await db().update(schema.jobs).set({ cvStatus: "generating" }).where(eq(schema.jobs.id, jobId));
  try {
    const [analysis] = await db().select().from(schema.jobAnalyses).where(eq(schema.jobAnalyses.jobId, jobId)).orderBy(desc(schema.jobAnalyses.createdAt)).limit(1);
    const prefs = await getPreferences(userId);
    const base = baseRow.base;
    const adLang = analysis?.facts.adLanguage ?? job.language;
    const targetLanguage: "pl" | "en" = prefs.cvLanguage !== "auto" ? prefs.cvLanguage : adLang === "pl" || adLang === "en" ? adLang : base.language;
    const requirements = analysis?.requirements ?? [];
    const gapSkills = requirements.filter((r) => r.category === "actual_gap" || r.category === "confirmation_required").map((r) => r.skillName);
    const corpus = await buildFactCorpus(userId, base, gapSkills);
    const confirmed = await db().select().from(schema.gapQuestions).where(and(eq(schema.gapQuestions.userId, userId)));
    const confirmedAnswers = confirmed.filter((q) => q.status === "confirmed" || q.status === "refined").map((q) => `- ${q.skillName}: ${q.answer ?? q.proposedCvText ?? "confirmed"}${q.proposedCvText ? ` (suggested phrasing: ${q.proposedCvText})` : ""}`).join("\n");

    const { data, model } = await tailorCv(userId, {
      cvJson: JSON.stringify(base),
      verifiedFacts: corpus.factsText,
      confirmedAnswers,
      jobText: `${job.title} – ${job.companyName ?? ""}\n\n${job.descriptionText}`,
      requirements: JSON.stringify(requirements.map((r) => ({ id: r.id, text: r.text, importance: r.importance, category: r.category, evidence: r.evidence, cvSuggestion: r.cvSuggestion }))),
      targetLanguage,
      restrictToSectionId: opts.restrictToSectionId ?? null,
    });

    const reqText = new Map(requirements.map((r) => [r.id, r.text]));
    const accepted: CvChange[] = [];
    const rejected: { change: unknown; reason: string }[] = [];
    for (const c of data.changes) {
      if (opts.restrictToSectionId && c.sectionId !== opts.restrictToSectionId) {
        rejected.push({ change: c, reason: "outside requested section" });
        continue;
      }
      const change: CvChange = {
        id: randomUUID().slice(0, 8),
        op: c.op,
        sectionId: c.sectionId,
        itemId: c.itemId,
        bulletId: c.op === "add_bullet" ? `${c.itemId}n${randomUUID().slice(0, 4)}` : c.bulletId,
        before: beforeText(base, c),
        after: c.after,
        order: c.order,
        justification: c.justification,
        requirementIds: c.requirementIds,
        requirementTexts: c.requirementIds.map((id) => reqText.get(id)).filter((x): x is string => Boolean(x)),
        factRefs: c.factRefs,
        status: "proposed",
        origin: "ai",
      };
      const v = validateChange(base, change, corpus);
      if (v.ok) accepted.push(change);
      else rejected.push({ change: c, reason: v.reason ?? "invalid" });
    }

    // Section regeneration keeps the rest of the previous version.
    let changes = accepted;
    let parentVersionId: string | null = null;
    if (opts.fromVersionId) {
      const prev = await db().query.cvVersions.findFirst({ where: and(eq(schema.cvVersions.userId, userId), eq(schema.cvVersions.id, opts.fromVersionId)) });
      if (prev) {
        parentVersionId = prev.id;
        const keep = prev.changes.filter((c) => (opts.restrictToSectionId ? c.sectionId !== opts.restrictToSectionId || c.origin === "user" : c.origin === "user"));
        changes = [...keep, ...accepted];
      }
    }
    const [last] = await db().select({ n: schema.cvVersions.versionNumber }).from(schema.cvVersions).where(eq(schema.cvVersions.jobId, jobId)).orderBy(desc(schema.cvVersions.versionNumber)).limit(1);
    await db().update(schema.cvVersions).set({ status: "superseded" }).where(and(eq(schema.cvVersions.jobId, jobId), eq(schema.cvVersions.status, "draft")));
    const [version] = await db()
      .insert(schema.cvVersions)
      .values({ userId, jobId, baseDocumentId: baseRow.baseDocumentId, parentVersionId, versionNumber: (last?.n ?? 0) + 1, language: targetLanguage, base, changes, status: "draft", createdBy: "ai", promptVersion: `${CV_TAILORING.id}@${CV_TAILORING.version}`, model, rejectedByValidator: rejected })
      .returning();
    await db().update(schema.jobs).set({ cvStatus: "ready" }).where(eq(schema.jobs.id, jobId));
    await recordEvent("info", "cv", "cv.tailored", `Tailored CV v${version.versionNumber} created`, { jobId, changes: changes.length, rejectedByValidator: rejected.length }, userId);
    return version;
  } catch (err) {
    await db().update(schema.jobs).set({ cvStatus: "failed", analysisError: errorMessage(err) }).where(eq(schema.jobs.id, jobId));
    throw err;
  }
}

export async function getVersion(userId: string, versionId: string) {
  return db().query.cvVersions.findFirst({ where: and(eq(schema.cvVersions.userId, userId), eq(schema.cvVersions.id, versionId)) });
}

export async function listVersions(userId: string, jobId: string) {
  return db().select().from(schema.cvVersions).where(and(eq(schema.cvVersions.userId, userId), eq(schema.cvVersions.jobId, jobId))).orderBy(desc(schema.cvVersions.versionNumber));
}

export function renderVersion(version: { base: CvDocument; changes: CvChange[]; language: string }): CvDocument {
  const cv = applyChanges(version.base, version.changes);
  return { ...cv, language: (version.language as "pl" | "en") ?? cv.language };
}

async function saveChanges(userId: string, versionId: string, mutate: (changes: CvChange[]) => CvChange[]) {
  const v = await getVersion(userId, versionId);
  if (!v) throw new Error("CV version not found");
  const changes = mutate(structuredClone(v.changes));
  await db().update(schema.cvVersions).set({ changes }).where(eq(schema.cvVersions.id, v.id));
  return { ...v, changes };
}

export function setChangeStatus(userId: string, versionId: string, changeId: string | "all", status: "accepted" | "rejected" | "proposed") {
  return saveChanges(userId, versionId, (changes) => changes.map((c) => (changeId === "all" || c.id === changeId ? { ...c, status } : c)));
}

/** Manual edit by the user – trusted input, recorded as a user change. */
export function manualEdit(userId: string, versionId: string, edit: { sectionId: string | null; itemId: string | null; bulletId: string | null; op: "replace_bullet" | "replace_section_text" | "add_bullet" | "remove_bullet" | "replace_headline"; text: string | null }) {
  return saveChanges(userId, versionId, (changes) => {
    // Supersede earlier changes to the same target
    const sameTarget = (c: CvChange) => c.op === edit.op && c.sectionId === edit.sectionId && c.itemId === edit.itemId && c.bulletId === edit.bulletId && edit.op !== "add_bullet";
    const kept = changes.map((c) => (sameTarget(c) ? { ...c, status: "rejected" as const } : c));
    const base = null;
    kept.push({
      id: randomUUID().slice(0, 8),
      op: edit.op,
      sectionId: edit.sectionId,
      itemId: edit.itemId,
      bulletId: edit.op === "add_bullet" ? `${edit.itemId}u${randomUUID().slice(0, 4)}` : edit.bulletId,
      before: base,
      after: edit.text,
      order: null,
      justification: "Manual edit",
      requirementIds: [],
      requirementTexts: [],
      factRefs: [],
      status: "accepted",
      origin: "user",
    });
    return kept;
  });
}

/** Snapshot the current state as a new version (history). */
export async function snapshotVersion(userId: string, versionId: string, status: "draft" | "final" = "draft") {
  const v = await getVersion(userId, versionId);
  if (!v || !v.jobId) throw new Error("CV version not found");
  const [last] = await db().select({ n: schema.cvVersions.versionNumber }).from(schema.cvVersions).where(eq(schema.cvVersions.jobId, v.jobId)).orderBy(desc(schema.cvVersions.versionNumber)).limit(1);
  await db().update(schema.cvVersions).set({ status: "superseded" }).where(and(eq(schema.cvVersions.jobId, v.jobId), eq(schema.cvVersions.status, "draft")));
  const [copy] = await db()
    .insert(schema.cvVersions)
    .values({ userId, jobId: v.jobId, baseDocumentId: v.baseDocumentId, parentVersionId: v.id, versionNumber: (last?.n ?? 0) + 1, language: v.language, template: v.template, base: v.base, changes: v.changes, status, createdBy: "user", promptVersion: v.promptVersion, model: v.model, rejectedByValidator: v.rejectedByValidator })
    .returning();
  return copy;
}

export const restoreVersion = (userId: string, versionId: string) => snapshotVersion(userId, versionId, "draft");

export async function setTemplate(userId: string, versionId: string, template: TemplateId) {
  await db().update(schema.cvVersions).set({ template }).where(and(eq(schema.cvVersions.userId, userId), eq(schema.cvVersions.id, versionId)));
}

export async function exportVersion(userId: string, versionId: string, format: "pdf" | "docx" | "md", which: "optimized" | "original" = "optimized") {
  const v = await getVersion(userId, versionId);
  if (!v) throw new Error("CV version not found");
  const cv = which === "original" ? v.base : renderVersion(v);
  const job = v.jobId ? await db().query.jobs.findFirst({ where: eq(schema.jobs.id, v.jobId) }) : null;
  const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const name = `CV-${slug(cv.header.fullName)}${job ? `-${slug(job.companyName ?? job.title)}` : ""}-v${v.versionNumber}`;
  const template = (v.template as TemplateId) ?? "classic";
  if (format === "md") return { filename: `${name}.md`, contentType: "text/markdown; charset=utf-8", data: Buffer.from(cvToMarkdown(cv), "utf8") };
  if (format === "docx") return { filename: `${name}.docx`, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", data: await renderDocx(cv, template) };
  return { filename: `${name}.pdf`, contentType: "application/pdf", data: await renderPdf(cv, template) };
}
