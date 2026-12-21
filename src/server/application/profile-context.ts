/**
 * Renders the Master Career Profile into a compact, deterministic text block used as cacheable
 * context for AI modules. Contact data is never included.
 */
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import type { ExperienceEntry, ProfileEntryData } from "@/server/domain/types";

export interface ProfileContext {
  version: number;
  text: string;
  shortSummary: string;
  hasProfile: boolean;
}

export async function buildProfileContext(userId: string): Promise<ProfileContext> {
  const [profile, entries, skillRows, answers] = await Promise.all([
    db().query.careerProfiles.findFirst({ where: eq(schema.careerProfiles.userId, userId) }),
    db().select().from(schema.profileEntries).where(eq(schema.profileEntries.userId, userId)).orderBy(asc(schema.profileEntries.type), asc(schema.profileEntries.sortOrder)),
    db().select().from(schema.skills).where(eq(schema.skills.userId, userId)).orderBy(asc(schema.skills.normalizedKey)),
    db().select().from(schema.gapQuestions).where(eq(schema.gapQuestions.userId, userId)).orderBy(asc(schema.gapQuestions.createdAt)),
  ]);

  const lines: string[] = ["CANDIDATE PROFILE (verified facts unless marked otherwise)"];
  if (profile) {
    lines.push(`Headline: ${profile.headline ?? "-"}`);
    lines.push(`Seniority: ${profile.seniority ?? "unknown"}; years of experience: ${profile.yearsOfExperience ?? "unknown"}`);
    lines.push(`Industries: ${profile.industries.join(", ") || "-"}`);
    if (profile.summary) lines.push(`Summary: ${profile.summary}`);
  }

  const byType = (t: string) => entries.filter((e) => e.type === t).map((e) => e.data as ProfileEntryData);
  const exps = byType("experience") as ExperienceEntry[];
  if (exps.length) {
    lines.push("", "EXPERIENCE");
    for (const e of exps) {
      lines.push(`- ${e.title} @ ${e.company} (${e.startDate ?? "?"} – ${e.endDate ?? "present"})${e.location ? `, ${e.location}` : ""}`);
      if (e.summary) lines.push(`  Summary: ${e.summary}`);
      for (const r of e.responsibilities) lines.push(`  • ${r}`);
      for (const a of e.achievements) lines.push(`  ★ ${a}`);
      if (e.technologies.length) lines.push(`  Tech: ${e.technologies.join(", ")}`);
      if (e.industries.length) lines.push(`  Industry: ${e.industries.join(", ")}`);
      if (e.managementScope?.teamSize || e.managementScope?.description) lines.push(`  Management: ${[e.managementScope.teamSize ? `team ${e.managementScope.teamSize}` : null, e.managementScope.description].filter(Boolean).join("; ")}`);
    }
  }
  for (const [type, label] of [["project", "PROJECTS"], ["education", "EDUCATION"], ["certification", "CERTIFICATIONS"], ["language", "LANGUAGES"]] as const) {
    const items = byType(type);
    if (!items.length) continue;
    lines.push("", label);
    for (const it of items) {
      if (it.kind === "project") lines.push(`- ${it.name}${it.role ? ` (${it.role})` : ""}: ${it.description}${it.technologies.length ? ` [${it.technologies.join(", ")}]` : ""}`);
      if (it.kind === "education") lines.push(`- ${[it.degree, it.field].filter(Boolean).join(", ")} – ${it.institution} ${it.endDate ?? ""}`.trim());
      if (it.kind === "certification") lines.push(`- ${it.name}${it.issuer ? ` (${it.issuer})` : ""}${it.date ? ` ${it.date}` : ""}`);
      if (it.kind === "language") lines.push(`- ${it.language}: ${it.level}`);
    }
  }

  const group = (status: string) => skillRows.filter((s) => s.status === status);
  const fmt = (s: (typeof skillRows)[number]) => `${s.name}${s.years ? ` (${s.years}y)` : ""}`;
  lines.push("", "SKILLS");
  lines.push(`Confirmed by candidate: ${group("confirmed").map(fmt).join(", ") || "-"}`);
  lines.push(`Stated in documents: ${group("document").map(fmt).join(", ") || "-"}`);
  lines.push(`Inferred by AI (not verified): ${group("inferred").map(fmt).join(", ") || "-"}`);
  lines.push(`Unconfirmed: ${group("unconfirmed").map(fmt).join(", ") || "-"}`);
  lines.push(`Candidate does NOT have (rejected): ${group("rejected").map(fmt).join(", ") || "-"}`);
  if (profile?.transferableSkills.length) lines.push(`Transferable: ${profile.transferableSkills.join(", ")}`);

  const answered = answers.filter((a) => a.status !== "open" && a.status !== "skipped");
  if (answered.length) {
    lines.push("", "CANDIDATE ANSWERS TO EARLIER QUESTIONS");
    for (const a of answered) lines.push(`- [${a.status}] ${a.skillName}: ${a.answer ?? (a.status === "rejected" ? "does not have this" : "confirmed")}`);
  }

  const shortSummary = [profile?.headline, profile?.seniority ? `Seniority: ${profile.seniority}` : null, exps.slice(0, 4).map((e) => `${e.title} @ ${e.company}`).join("; "), `Key skills: ${[...group("confirmed"), ...group("document")].slice(0, 30).map((s) => s.name).join(", ")}`]
    .filter(Boolean)
    .join("\n");

  return { version: profile?.version ?? 0, text: lines.join("\n"), shortSummary, hasProfile: Boolean(profile) && exps.length > 0 };
}
