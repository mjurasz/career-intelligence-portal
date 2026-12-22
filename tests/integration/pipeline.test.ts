/**
 * End-to-end flow of the MVP acceptance criteria against a real PostgreSQL database, with the AI
 * provider replaced by a deterministic test double (no network, no cost).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, schema, closeDb } from "@/server/infrastructure/db/client";
import { stopQueue } from "@/server/infrastructure/queue";
import { setAiProvider } from "@/server/ai/gateway";
import { createUser } from "@/server/application/user-service";
import { analyzeProfile, getProfile, importDocument } from "@/server/application/profile-service";
import { analyzeSelected, enqueueAnalysis, ingestPostings, listBoard, moveJob, markMissingPostings, updateJobDescription } from "@/server/application/job-service";
import { analyzeJob } from "@/server/application/matching-service";
import { answerQuestion, listQuestions } from "@/server/application/question-service";
import { exportVersion, renderVersion, setChangeStatus, tailorForJob } from "@/server/application/cv-service";
import { savePreferences, getPreferences, getLearnedPreferences } from "@/server/application/preference-service";
import { closeInterruptedSyncs, createSource, enqueueDueSources, requestRunAll, runSync, setAutoAnalyze, setAutoSync, syncStatus } from "@/server/application/source-service";
import { dashboard } from "@/server/application/insights-service";
import { deleteAllData, exportAllData } from "@/server/application/privacy-service";
import { greenhouseAdapter } from "@/server/integrations/adapters/greenhouse";
import { baseJob } from "@/server/integrations/normalize";
import { FakeAiProvider, fakeResponses, resetDatabase, SAMPLE_CV } from "./helpers";
import { greenhouseBoard } from "../fixtures/sources";

const fake = new FakeAiProvider(fakeResponses);
let userId: string;

beforeAll(async () => {
  await resetDatabase();
  setAiProvider(fake);
  const u = await createUser("test@example.com", "correct horse battery", "Jan Kowalski");
  userId = u.id;
});
afterAll(async () => {
  setAiProvider(null);
  await stopQueue();
  await closeDb();
});

describe("MVP flow", () => {
  let jobId: string;

  it("1–2: imports a CV and builds the Master Career Profile with provenance", async () => {
    const { document } = await importDocument(userId, { filename: "cv.txt", mimeType: "text/plain", data: Buffer.from(SAMPLE_CV) });
    expect(document.isPrimary).toBe(true);
    await analyzeProfile(userId);
    const p = await getProfile(userId);
    expect(p.profile?.seniority).toBe("manager");
    expect(p.entries.filter((e) => e.type === "experience")).toHaveLength(2);
    const sap = p.skills.find((s) => s.normalizedKey === "sap hr")!;
    expect(sap.status).toBe("document");
    expect(p.skills.find((s) => s.normalizedKey === "api design")!.status).toBe("inferred");
    expect(p.careerPaths.map((c) => c.title)).toContain("Solution Architect");
    // Contact data must not reach the AI provider
    const analyzerCall = fake.calls.find((c) => c.promptId === "career-profile-analyzer")!;
    expect(analyzerCall.userContent).not.toContain("jan.kowalski@example.com");
    expect(analyzerCall.userContent).not.toContain("600 700 800");
    expect(analyzerCall.userContent).not.toContain("Jan Kowalski");
  });

  it("3: stores search preferences", async () => {
    const prefs = await getPreferences(userId);
    await savePreferences(userId, { ...prefs, workModels: ["remote", "hybrid"], languages: ["pl", "en"], matchThreshold: 70 });
    expect((await getPreferences(userId)).matchThreshold).toBe(70);
  });

  it("4: ingests offers from a source adapter, idempotently and with deduplication", async () => {
    const src = await createSource(userId, { type: "greenhouse", name: "Example GH", config: { boards: [{ token: "example", companyName: "Example" }] } });
    const res = await greenhouseAdapter.fetch({ config: { boards: [{ token: "example", companyName: "Example" }], locationFilter: [] }, secrets: null, queries: [], since: null, log: () => undefined, http: { getJson: async () => greenhouseBoard as never, getText: async () => ({ text: "", contentType: "", status: 200 }), postJson: async () => { throw new Error("unused"); } } });
    const first = await ingestPostings(userId, src.id, res.postings);
    expect(first.created).toBe(1);
    const again = await ingestPostings(userId, src.id, res.postings);
    expect(again.created).toBe(0);
    expect(again.updated).toBe(1);
    // Same offer arriving via a LinkedIn alert e-mail → duplicate of the canonical job
    const viaEmail = await ingestPostings(userId, null, [baseJob({ externalId: "linkedin:1", sourceType: "email:linkedin", title: "Enterprise Architect", companyName: "Example", workModel: "remote", descriptionText: "short" })]);
    expect(viaEmail.duplicates).toBe(1);
    const board = await listBoard(userId);
    expect(board).toHaveLength(1);
    expect(board[0].sourceCount).toBe(2);
    jobId = board[0].id;
  });

  it("5 + 7: analyses the offer with transparent scores and gap categories", async () => {
    // Analysis never starts on its own: a queued job for an offer the user hasn't sent to analysis does nothing
    expect((await analyzeJob(userId, jobId)).status).toBe("not_requested");
    expect(await analyzeSelected(userId, [jobId])).toBe(1);
    const r = await analyzeJob(userId, jobId);
    expect(r.status).toBe("done");
    const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
    expect(job!.status).toBe("pending_review");
    expect(job!.overallScore).toBeGreaterThan(0);
    const [analysis] = await db().select().from(schema.jobAnalyses).where(eq(schema.jobAnalyses.jobId, jobId));
    expect(analysis.requirements.map((x) => x.category)).toEqual(["missing_in_cv", "fully_matched", "confirmation_required", "actual_gap"]);
    expect(analysis.scores.technical.score).not.toBeNull();
    expect(analysis.explanation.unknowns.length).toBeGreaterThanOrEqual(0);
    expect(analysis.promptVersion).toMatch(/^job-matching@/);
    // The profile is sent as cacheable context
    expect(fake.calls.find((c) => c.promptId === "job-matching")!.cachedContext).toContain("CANDIDATE PROFILE");
  });

  it("8: answers a gap question and stores the confirmed fact in the profile; does not re-ask", async () => {
    const open = await listQuestions(userId);
    expect(open.map((q) => q.skillName).sort()).toEqual(["Enterprise integration architecture", "TOGAF"]);
    const q = open.find((x) => x.skillName.startsWith("Enterprise"))!;
    await answerQuestion(userId, q.id, "refine", "Yes – I chose the middleware and designed the interface contracts.");
    const tog = open.find((x) => x.skillName === "TOGAF")!;
    await answerQuestion(userId, tog.id, "reject");
    const p = await getProfile(userId);
    const s = p.skills.find((x) => x.normalizedKey === "enterprise integration architecture")!;
    expect(s.status).toBe("confirmed");
    expect(s.source).toBe("user_answer");
    expect(p.skills.find((x) => x.normalizedKey === "togaf")!.status).toBe("rejected");
    // Re-analysis must not create the same questions again
    await analyzeJob(userId, jobId, { force: true });
    expect(await listQuestions(userId)).toHaveLength(0);
  });

  it("6 + 9: accepting the offer records feedback and the tailoring engine proposes validated changes", async () => {
    await moveJob(userId, jobId, { status: "accepted" });
    expect((await getLearnedPreferences(userId)).some((p) => p.dimension === "role_family")).toBe(true);
    const v = await tailorForJob(userId, jobId);
    // Invented number and unconfirmed Kubernetes are rejected by the validator
    expect(v.rejectedByValidator.map((r) => r.reason).join(" ")).toMatch(/40/);
    expect(v.rejectedByValidator.map((r) => r.reason).join(" ")).toMatch(/Kubernetes/i);
    // Inferred (unconfirmed) skill "System integration" may not be introduced either
    expect(v.rejectedByValidator.map((r) => r.reason).join(" ")).toMatch(/System integration/);
    expect(v.changes.map((c) => c.op).sort()).toEqual(["reorder_items", "replace_bullet"]);
    expect(v.changes.every((c) => c.status === "proposed")).toBe(true);
    const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
    expect(job!.cvStatus).toBe("ready");

    // 10: compare – accepted changes are applied, original untouched
    const after = await setChangeStatus(userId, v.id, v.changes.find((c) => c.op === "replace_bullet")!.id, "accepted");
    const cv = renderVersion(after);
    expect(cv.sections[1].items[0].bullets[0].text).toContain("Designed integration architecture");
    expect(after.base.sections[1].items[0].bullets[0].text).toContain("Led integration");
    expect(cv.sections[1].items[0].title).toBe("IT Project Manager");

    // 11: export
    const pdf = await exportVersion(userId, v.id, "pdf");
    expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
    const docx = await exportVersion(userId, v.id, "docx");
    expect(docx.data[0]).toBe(0x50);
    const md = await exportVersion(userId, v.id, "md");
    expect(md.data.toString()).toContain("Designed integration architecture");
  });

  it("expires postings missing from complete listings and reports dashboard stats", async () => {
    const src = (await db().select().from(schema.jobSources))[0];
    await markMissingPostings(userId, src.id, new Set());
    await markMissingPostings(userId, src.id, new Set());
    // still active via the e-mail posting → not expired
    const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
    expect(job!.availability).not.toBe("expired");
    const d = await dashboard(userId);
    expect(d.sample.analysedJobs).toBe(1);
    expect(d.realGaps.map((g) => g.skill)).toContain("kubernetes");
  });

  it("full offer text upgrades a listing snippet and a later listing does not overwrite it", async () => {
    const base = { externalId: "pracuj-upgrade-1", sourceType: "pracuj", title: "Kierownik archiwum map", companyName: "Kartografia Testowa" };
    const snippet = baseJob({ ...base, descriptionText: "Skrót oferty. ".repeat(20), raw: { snippetOnly: true } });
    const full = baseJob({ ...base, descriptionText: "Pełna treść oferty. ".repeat(16), raw: { snippetOnly: false } });
    const [jobId] = (await ingestPostings(userId, null, [snippet])).newJobIds;
    expect((await ingestPostings(userId, null, [full])).changedJobIds).toEqual([jobId]);
    expect((await ingestPostings(userId, null, [snippet])).changedJobIds).toEqual([]);
    const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
    expect(job?.descriptionText).toBe(full.descriptionText);

    // Applied while only the summary was saved: the full text is still accepted, without re-analysis
    await db().update(schema.jobs).set({ status: "applied", descriptionText: snippet.descriptionText }).where(eq(schema.jobs.id, jobId));
    await db().update(schema.jobPostings).set({ raw: { snippetOnly: true } }).where(eq(schema.jobPostings.jobId, jobId));
    expect((await ingestPostings(userId, null, [full])).changedJobIds).toEqual([]);
    expect((await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) }))?.descriptionText).toBe(full.descriptionText);
    await db().delete(schema.jobs).where(eq(schema.jobs.id, jobId));
  });

  it("applied column keeps the full offer text and the CV that was sent", async () => {
    await moveJob(userId, jobId, { status: "applied" });
    const applied = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
    expect(applied!.status).toBe("applied");
    expect(applied!.appliedAt).toBeInstanceOf(Date);
    const [cv] = await db().select({ id: schema.cvVersions.id }).from(schema.cvVersions).where(eq(schema.cvVersions.jobId, jobId));
    expect(applied!.appliedCvVersionId).toBe(cv.id);
    expect((await listBoard(userId)).find((j) => j.id === jobId)?.appliedAt).toBeTruthy();

    // A snippet-only offer: a full-text fetch is queued, later syncs don't overwrite it, pasted text is kept without AI cost
    const snippet = baseJob({ externalId: "snip-1", sourceType: "jooble", title: "Delivery Lead", companyName: "Acme", url: "https://example.com/o/1", descriptionText: "Short snippet." });
    const { newJobIds: [id] } = await ingestPostings(userId, null, [snippet]);
    await moveJob(userId, id, { status: "applied" });
    const q = await db().execute(sql`select count(*)::int as n from pgboss.job where name = 'job.full-text' and data->>'jobId' = ${id}`);
    expect(Number((q.rows[0] as { n: number }).n)).toBe(1);
    await ingestPostings(userId, null, [{ ...snippet, descriptionText: "Rewritten ad text. ".repeat(50) }]);
    expect((await db().query.jobs.findFirst({ where: eq(schema.jobs.id, id) }))!.descriptionText).toBe("Short snippet.");
    const before = (await db().query.jobs.findFirst({ where: eq(schema.jobs.id, id) }))!.analysisStatus;
    await updateJobDescription(userId, id, "Full ad text as sent. ".repeat(100));
    const after = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, id) });
    expect(after!.descriptionText).toContain("Full ad text as sent.");
    expect(after!.analysisStatus).toBe(before);
  });

  it("moving a card back out of Rejected undoes the learned signal", async () => {
    const [j] = await db().insert(schema.jobs).values({ userId, fingerprint: "undo", contentHash: "undo", title: "Bad Fit Co role", companyName: "Bad Fit Co", status: "pending_review" }).returning();
    const companyWeight = async () => (await getLearnedPreferences(userId)).find((p) => p.dimension === "company" && p.value === "bad fit co")?.weight ?? 0;
    await moveJob(userId, j.id, { status: "rejected", reasonCode: "company" });
    expect(await companyWeight()).toBeLessThan(0);
    await moveJob(userId, j.id, { status: "pending_review" });
    expect(await companyWeight()).toBe(0);
    expect(await db().select().from(schema.jobFeedback).where(eq(schema.jobFeedback.jobId, j.id))).toHaveLength(0);
  });

  it("records a failed sync with a clear error and backoff", async () => {
    const src = await createSource(userId, { type: "adzuna", name: "Adzuna", config: {} });
    await runSync(userId, src.id, "manual");
    const row = await db().query.jobSources.findFirst({ where: eq(schema.jobSources.id, src.id) });
    expect(row!.lastStatus).toBe("failed");
    expect(row!.lastError).toMatch(/app_id/);
    expect(row!.enabled).toBe(false); // permanent config error → paused
  });

  it("fetches only on demand unless automatic fetching is turned on", async () => {
    const src = await createSource(userId, { type: "rss", name: "Manual RSS", config: { feeds: [{ url: "https://example.com/jobs.rss" }] } });
    await db().update(schema.jobSources).set({ nextRunAt: new Date(Date.now() - 60_000) }).where(eq(schema.jobSources.id, src.id));
    expect((await syncStatus(userId)).autoSync).toBe(false);
    expect(await enqueueDueSources()).toBe(0); // default: no automatic fetching
    const { queued } = await requestRunAll(userId);
    expect(queued).toBeGreaterThanOrEqual(1);
    expect((await syncStatus(userId)).active).toBeGreaterThanOrEqual(1); // button shows "in progress"
    await setAutoSync(userId, true);
    expect(await enqueueDueSources()).toBeGreaterThanOrEqual(1);
    await setAutoSync(userId, false);
  });

  it("closes syncs interrupted by a worker restart and never queues a source twice", async () => {
    expect((await requestRunAll(userId)).queued).toBe(0); // still queued from the previous test
    await db().execute(sql`update pgboss.job set state = 'active', started_on = now() where name = 'source.sync' and state = 'created'`);
    const src = (await db().select().from(schema.jobSources).where(eq(schema.jobSources.userId, userId)))[0];
    const [run] = await db().insert(schema.syncRuns).values({ userId, sourceId: src.id, trigger: "manual" }).returning();
    expect((await syncStatus(userId)).current?.name).toBe(src.name);
    expect(await closeInterruptedSyncs()).toBe(1);
    expect(await syncStatus(userId)).toMatchObject({ active: 0, current: null });
    expect((await db().query.syncRuns.findFirst({ where: eq(schema.syncRuns.id, run.id) }))?.errors[0].message).toMatch(/Interrupted/);
    // A run left behind long ago does not keep the button busy either
    await db().insert(schema.syncRuns).values({ userId, sourceId: src.id, trigger: "manual", startedAt: new Date(Date.now() - 3600_000) });
    expect((await syncStatus(userId)).active).toBe(0);
  });

  it("AI analysis starts only on request unless automatic analysis is turned on", async () => {
    const queuedFor = async (id: string) => Number(((await db().execute(sql`select count(*)::int as n from pgboss.job where name = 'job.analyze' and data->>'jobId' = ${id}`)).rows[0] as { n: number }).n);
    const { newJobIds: [a] } = await ingestPostings(userId, null, [baseJob({ externalId: "manual-a", sourceType: "rss", title: "Programme Manager", descriptionText: "Run programmes. ".repeat(20) })]);
    await enqueueAnalysis([a], userId); // what fetching and imports call
    expect(await queuedFor(a)).toBe(0);
    expect((await db().query.jobs.findFirst({ where: eq(schema.jobs.id, a) }))!.analysisRequestedAt).toBeNull();
    await setAutoAnalyze(userId, true);
    const { newJobIds: [b] } = await ingestPostings(userId, null, [baseJob({ externalId: "manual-b", sourceType: "rss", title: "Portfolio Manager", descriptionText: "Run portfolios. ".repeat(20) })]);
    await enqueueAnalysis([b], userId);
    expect(await queuedFor(b)).toBe(1);
    await setAutoAnalyze(userId, false);
  });

  it("enforces the AI budget", async () => {
    const settings = await db().query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId) });
    await db().update(schema.userSettings).set({ ai: { ...settings!.ai, dailyBudgetUsd: 0 } }).where(eq(schema.userSettings.userId, userId));
    const [j] = await db().insert(schema.jobs).values({ userId, fingerprint: "x", contentHash: "y", title: "Cloud Architect", descriptionText: "Design cloud platforms. ".repeat(40), analysisRequestedAt: new Date() }).returning();
    const r = await analyzeJob(userId, j.id);
    expect(r.status).toBe("skipped");
    const after = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, j.id) });
    expect(after!.analysisStatus).toBe("skipped_budget");
  });

  it("GDPR: exports and deletes all data", async () => {
    const data = await exportAllData(userId);
    expect(data.user?.email).toBe("test@example.com");
    expect(JSON.stringify(data)).not.toContain("passwordHash");
    await deleteAllData(userId);
    expect(await db().select().from(schema.jobs)).toHaveLength(0);
    expect(await db().select().from(schema.skills)).toHaveLength(0);
  });
});
