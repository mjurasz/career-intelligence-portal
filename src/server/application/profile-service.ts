/** Master Career Profile use cases: document import, AI analysis, skill ledger, manual edits. */
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { sha256 } from "@/server/infrastructure/crypto";
import { extractDocumentText } from "@/server/infrastructure/text-extraction";
import { stripContactData } from "@/server/infrastructure/redact";
import { recordEvent, errorMessage } from "@/server/infrastructure/logger";
import { analyzeCareerDocuments, recommendCareerPaths, structureCv } from "@/server/ai/modules";
import { CAREER_PROFILE_ANALYZER } from "@/server/ai/prompts";
import { loadAiSettings } from "@/server/ai/gateway";
import { detectLanguage, normalizeSkillKey } from "@/server/domain/text";
import type { ProfileEntryData, SkillCategory, SkillSource, SkillStatus } from "@/server/domain/types";
import { buildProfileContext } from "./profile-context";
import { extractContactLine, guessFullName, toCvDocument } from "./cv-structure";

export const EXAMPLE_DOMAINS = [
  "Solution Architecture", "Product Architecture", "Enterprise Architecture", "Product Management", "Technical Product Management",
  "Business Analysis", "IT Management", "Program & Project Management", "Digital Transformation", "Cloud Architecture",
  "System Integration", "SAP / HR Technology", "Artificial Intelligence", "Capital Markets Technology", "Technology Consulting", "Defense Technology",
];

export async function importDocument(userId: string, file: { filename: string; mimeType: string; data: Buffer }, opts: { kind?: string; linkedinUrl?: string | null } = {}) {
  const { text } = await extractDocumentText(file.filename, file.mimeType, file.data);
  const contentHash = sha256(file.data);
  const existing = await db().query.documents.findFirst({ where: and(eq(schema.documents.userId, userId), eq(schema.documents.contentHash, contentHash)) });
  if (existing) return { document: existing, duplicate: true };
  const hasPrimary = await db().query.documents.findFirst({ where: and(eq(schema.documents.userId, userId), eq(schema.documents.isPrimary, true)) });
  const [document] = await db()
    .insert(schema.documents)
    .values({
      userId,
      kind: opts.kind ?? "cv",
      filename: file.filename.slice(0, 200),
      mimeType: file.mimeType,
      sizeBytes: file.data.byteLength,
      contentHash,
      original: file.data,
      extractedText: text,
      language: detectLanguage(text),
      isPrimary: !hasPrimary && (opts.kind ?? "cv") === "cv",
      linkedinUrl: opts.linkedinUrl ?? null,
    })
    .returning();
  await recordEvent("info", "profile", "document.imported", `Document imported (${document.kind})`, { documentId: document.id, sizeBytes: document.sizeBytes }, userId);
  return { document, duplicate: false };
}

export async function listDocuments(userId: string) {
  return db()
    .select({ id: schema.documents.id, filename: schema.documents.filename, kind: schema.documents.kind, mimeType: schema.documents.mimeType, sizeBytes: schema.documents.sizeBytes, language: schema.documents.language, isPrimary: schema.documents.isPrimary, analyzedAt: schema.documents.analyzedAt, createdAt: schema.documents.createdAt, isDemo: schema.documents.isDemo })
    .from(schema.documents)
    .where(eq(schema.documents.userId, userId))
    .orderBy(desc(schema.documents.createdAt));
}

export async function setPrimaryDocument(userId: string, documentId: string) {
  await db().update(schema.documents).set({ isPrimary: false }).where(eq(schema.documents.userId, userId));
  await db().update(schema.documents).set({ isPrimary: true }).where(and(eq(schema.documents.userId, userId), eq(schema.documents.id, documentId)));
}

export async function deleteDocument(userId: string, documentId: string) {
  await db().delete(schema.documents).where(and(eq(schema.documents.userId, userId), eq(schema.documents.id, documentId)));
}

export async function setLinkedinUrl(userId: string, url: string | null) {
  if (url && !/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?$/.test(url)) throw new Error("Expected a LinkedIn profile URL like https://www.linkedin.com/in/your-name");
  await ensureProfileRow(userId);
  await db().update(schema.careerProfiles).set({ linkedinUrl: url, updatedAt: new Date() }).where(eq(schema.careerProfiles.userId, userId));
}

async function ensureProfileRow(userId: string) {
  await db().insert(schema.careerProfiles).values({ userId }).onConflictDoNothing();
}

async function setAnalysisState(userId: string, state: "idle" | "running" | "failed", error: string | null = null) {
  await ensureProfileRow(userId);
  await db().update(schema.careerProfiles).set({ analysisState: state, analysisError: error }).where(eq(schema.careerProfiles.userId, userId));
}

export async function markAnalysisQueued(userId: string) {
  await setAnalysisState(userId, "running");
}

/**
 * Builds/refreshes the Master Career Profile from all documents. Preserves user decisions:
 * confirmed/rejected skills and manual entries are never overwritten.
 */
export async function analyzeProfile(userId: string) {
  const docs = await db().select().from(schema.documents).where(eq(schema.documents.userId, userId)).orderBy(desc(schema.documents.isPrimary), desc(schema.documents.createdAt));
  if (!docs.length) throw new Error("Upload at least one document first");
  const user = await db().query.users.findFirst({ where: eq(schema.users.id, userId) });
  const primary = docs.find((d) => d.isPrimary) ?? docs[0];
  const fullName = user?.displayName ?? guessFullName(primary.extractedText);
  const settings = await loadAiSettings(userId);
  const redact = (t: string) => (settings.redactContactData ? stripContactData(t, fullName) : t);

  await setAnalysisState(userId, "running");
  try {
    const { data: analysis } = await analyzeCareerDocuments(userId, docs.map((d) => ({ name: d.filename, text: redact(d.extractedText) })));

    await db().transaction(async (tx) => {
      await tx.delete(schema.profileEntries).where(and(eq(schema.profileEntries.userId, userId), isNotNull(schema.profileEntries.sourceDocumentId)));
      const entries: { type: string; data: ProfileEntryData }[] = [
        ...analysis.experiences.map((e) => ({
          type: "experience",
          data: { kind: "experience" as const, company: e.company, title: e.title, startDate: e.startDate, endDate: e.endDate, location: e.location, summary: e.summary, responsibilities: e.responsibilities, achievements: e.achievements, technologies: e.technologies, industries: e.industries, managementScope: e.teamSize || e.managementDescription ? { teamSize: e.teamSize, description: e.managementDescription } : null },
        })),
        ...analysis.education.map((e) => ({ type: "education", data: { kind: "education" as const, ...e } })),
        ...analysis.certifications.map((c) => ({ type: "certification", data: { kind: "certification" as const, ...c } })),
        ...analysis.languages.map((l) => ({ type: "language", data: { kind: "language" as const, ...l } })),
        ...analysis.projects.map((p) => ({ type: "project", data: { kind: "project" as const, ...p } })),
      ];
      if (entries.length) {
        await tx.insert(schema.profileEntries).values(entries.map((e, i) => ({ userId, type: e.type, data: e.data, sourceDocumentId: primary.id, sortOrder: i })));
      }

      const existing = await tx.select().from(schema.skills).where(eq(schema.skills.userId, userId));
      const byKey = new Map(existing.map((s) => [s.normalizedKey, s]));
      for (const sk of analysis.skills) {
        const key = normalizeSkillKey(sk.name);
        if (!key) continue;
        const cur = byKey.get(key);
        const status: SkillStatus = sk.basis === "explicit" ? "document" : "inferred";
        if (cur) {
          // Never downgrade user decisions.
          if (cur.status === "confirmed" || cur.status === "rejected" || cur.source === "manual" || cur.source === "user_answer") continue;
          if (cur.status === "document" && status === "inferred") continue;
          await tx.update(schema.skills).set({ status, evidence: sk.evidence, years: sk.years, category: sk.category, updatedAt: new Date() }).where(eq(schema.skills.id, cur.id));
        } else {
          await tx.insert(schema.skills).values({ userId, name: sk.name, normalizedKey: key, category: sk.category, status, source: sk.basis === "explicit" ? "document" : "ai_inference", sourceRef: primary.id, evidence: sk.evidence, years: sk.years, confidence: sk.basis === "explicit" ? 0.9 : 0.6 });
          byKey.set(key, { normalizedKey: key } as never);
        }
      }

      await tx
        .insert(schema.careerProfiles)
        .values({ userId })
        .onConflictDoNothing();
      const prof = await tx.query.careerProfiles.findFirst({ where: eq(schema.careerProfiles.userId, userId) });
      await tx
        .update(schema.careerProfiles)
        .set({
          headline: analysis.headline,
          summary: analysis.summary,
          seniority: analysis.seniority,
          yearsOfExperience: analysis.yearsOfExperience,
          industries: analysis.industries,
          transferableSkills: analysis.transferableSkills.map((t) => t.name),
          version: (prof?.version ?? 0) + 1,
          analyzerPromptVersion: `${CAREER_PROFILE_ANALYZER.id}@${CAREER_PROFILE_ANALYZER.version}`,
          analysisState: "idle",
          analysisError: null,
          isDemo: false,
          updatedAt: new Date(),
        })
        .where(eq(schema.careerProfiles.userId, userId));
      await tx.update(schema.documents).set({ analyzedAt: new Date() }).where(eq(schema.documents.userId, userId));
    });

    if (analysis.injectionSuspected) await recordEvent("warn", "ai", "prompt_injection.suspected", "Possible prompt injection detected in an uploaded document", {}, userId);

    // Structured base CV (original wording) for tailoring.
    const { data: structure } = await structureCv(userId, redact(primary.extractedText));
    const base = toCvDocument(structure, { fullName: fullName ?? "Candidate", contactLine: extractContactLine(primary.extractedText) });
    const [last] = await db().select().from(schema.cvVersions).where(and(eq(schema.cvVersions.userId, userId), isNull(schema.cvVersions.jobId))).orderBy(desc(schema.cvVersions.versionNumber)).limit(1);
    await db().insert(schema.cvVersions).values({ userId, jobId: null, baseDocumentId: primary.id, versionNumber: (last?.versionNumber ?? 0) + 1, language: base.language, base, changes: [], status: "final", createdBy: "ai" });

    await refreshCareerPaths(userId);
    await recordEvent("info", "profile", "profile.analyzed", "Master Career Profile updated", { experiences: analysis.experiences.length, skills: analysis.skills.length }, userId);
    // Offers that arrived before the profile existed can be analysed now – only if the user wants automatic analysis.
    const { analyzePending, autoAnalyzeEnabled } = await import("./job-service");
    if (await autoAnalyzeEnabled(userId)) await analyzePending(userId);
  } catch (err) {
    await setAnalysisState(userId, "failed", errorMessage(err));
    throw err;
  }
}

export async function refreshCareerPaths(userId: string) {
  const ctx = await buildProfileContext(userId);
  if (!ctx.hasProfile) return;
  const { data } = await recommendCareerPaths(userId, ctx.text, EXAMPLE_DOMAINS);
  await db().transaction(async (tx) => {
    await tx.delete(schema.careerPaths).where(and(eq(schema.careerPaths.userId, userId), eq(schema.careerPaths.status, "active")));
    if (data.paths.length) {
      await tx.insert(schema.careerPaths).values(data.paths.map((p) => ({ userId, title: p.title, rationale: p.rationale, fitScore: Math.round(Math.max(0, Math.min(100, p.fitScore))), searchKeywords: p.searchKeywords, isStretch: p.isStretch })));
    }
  });
}

export async function getProfile(userId: string) {
  const [profile, entries, skillRows, paths] = await Promise.all([
    db().query.careerProfiles.findFirst({ where: eq(schema.careerProfiles.userId, userId) }),
    db().select().from(schema.profileEntries).where(eq(schema.profileEntries.userId, userId)).orderBy(schema.profileEntries.type, schema.profileEntries.sortOrder),
    db().select().from(schema.skills).where(eq(schema.skills.userId, userId)).orderBy(schema.skills.name),
    db().select().from(schema.careerPaths).where(and(eq(schema.careerPaths.userId, userId), eq(schema.careerPaths.status, "active"))).orderBy(desc(schema.careerPaths.fitScore)),
  ]);
  return { profile, entries, skills: skillRows, careerPaths: paths };
}

async function bumpProfileVersion(userId: string) {
  await ensureProfileRow(userId);
  const prof = await db().query.careerProfiles.findFirst({ where: eq(schema.careerProfiles.userId, userId) });
  await db().update(schema.careerProfiles).set({ version: (prof?.version ?? 0) + 1, updatedAt: new Date() }).where(eq(schema.careerProfiles.userId, userId));
}

export async function updateProfileFields(userId: string, data: { headline?: string | null; summary?: string | null; seniority?: string | null; industries?: string[]; transferableSkills?: string[] }) {
  await ensureProfileRow(userId);
  await db().update(schema.careerProfiles).set({ ...data, updatedAt: new Date() }).where(eq(schema.careerProfiles.userId, userId));
  await bumpProfileVersion(userId);
}

export async function upsertSkill(
  userId: string,
  input: { name: string; category?: SkillCategory; status: SkillStatus; source: SkillSource; sourceRef?: string | null; evidence?: string | null; years?: number | null },
) {
  const key = normalizeSkillKey(input.name);
  if (!key) throw new Error("Skill name is empty");
  const [row] = await db()
    .insert(schema.skills)
    .values({ userId, name: input.name.trim(), normalizedKey: key, category: input.category ?? "technical", status: input.status, source: input.source, sourceRef: input.sourceRef ?? null, evidence: input.evidence ?? null, years: input.years ?? null, confidence: input.status === "confirmed" ? 1 : 0.7 })
    .onConflictDoUpdate({
      target: [schema.skills.userId, schema.skills.normalizedKey],
      set: { status: input.status, source: input.source, sourceRef: input.sourceRef ?? null, evidence: input.evidence ?? null, ...(input.years != null ? { years: input.years } : {}), ...(input.category ? { category: input.category } : {}), confidence: input.status === "confirmed" ? 1 : 0.7, updatedAt: new Date() },
    })
    .returning();
  await bumpProfileVersion(userId);
  return row;
}

export async function setSkillStatus(userId: string, skillId: string, status: SkillStatus) {
  await db().update(schema.skills).set({ status, source: "manual", confidence: status === "confirmed" ? 1 : status === "rejected" ? 1 : 0.5, updatedAt: new Date() }).where(and(eq(schema.skills.userId, userId), eq(schema.skills.id, skillId)));
  await bumpProfileVersion(userId);
}

export async function deleteSkill(userId: string, skillId: string) {
  await db().delete(schema.skills).where(and(eq(schema.skills.userId, userId), eq(schema.skills.id, skillId)));
  await bumpProfileVersion(userId);
}

export async function saveEntry(userId: string, input: { id?: string; type: string; data: ProfileEntryData }) {
  if (input.id) {
    // Editing an analysed entry turns it into a manual one so re-analysis won't overwrite it.
    await db().update(schema.profileEntries).set({ data: input.data, sourceDocumentId: null, updatedAt: new Date() }).where(and(eq(schema.profileEntries.userId, userId), eq(schema.profileEntries.id, input.id)));
  } else {
    await db().insert(schema.profileEntries).values({ userId, type: input.type, data: input.data, sortOrder: 999 });
  }
  await bumpProfileVersion(userId);
}

export async function deleteEntry(userId: string, entryId: string) {
  await db().delete(schema.profileEntries).where(and(eq(schema.profileEntries.userId, userId), eq(schema.profileEntries.id, entryId)));
  await bumpProfileVersion(userId);
}

export async function dismissCareerPath(userId: string, pathId: string) {
  await db().update(schema.careerPaths).set({ status: "dismissed" }).where(and(eq(schema.careerPaths.userId, userId), eq(schema.careerPaths.id, pathId)));
}

export async function getBaseCv(userId: string) {
  const [row] = await db().select().from(schema.cvVersions).where(and(eq(schema.cvVersions.userId, userId), isNull(schema.cvVersions.jobId))).orderBy(desc(schema.cvVersions.versionNumber)).limit(1);
  return row ?? null;
}
