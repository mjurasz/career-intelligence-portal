/**
 * Career Intelligence aggregates. All statistics describe the *monitored sample* (offers CIP has
 * seen from the configured sources) – not the whole labour market. The UI states this explicitly.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { toMonthly, convertCurrency } from "@/server/domain/salary";

const days = (n: number) => new Date(Date.now() - n * 86400_000);

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
}

export async function dashboard(userId: string, windowDays = 90) {
  const since = days(windowDays);
  const d = db();
  const [statusCounts, newWeek, bySource, buckets, categories, skills, salaryRows, snapshots, paths, sources] = await Promise.all([
    d.select({ status: schema.jobs.status, n: sql<number>`count(*)::int` }).from(schema.jobs).where(eq(schema.jobs.userId, userId)).groupBy(schema.jobs.status),
    d.select({ n: sql<number>`count(*)::int` }).from(schema.jobs).where(and(eq(schema.jobs.userId, userId), gte(schema.jobs.detectedAt, days(7)))),
    d.execute<{ source: string; n: number }>(sql`select split_part(jp.source_type, ':', 1) as source, count(distinct jp.job_id)::int as n from job_postings jp where jp.user_id = ${userId} and jp.first_seen_at >= ${since} group by 1 order by 2 desc`),
    d.execute<{ bucket: number; n: number }>(sql`select least(width_bucket(overall_score, 0, 100, 10), 10) as bucket, count(*)::int as n from jobs where user_id = ${userId} and overall_score is not null and detected_at >= ${since} group by 1 order by 1`),
    d.execute<{ category: string; n: number; avg: number; accepted: number }>(sql`select coalesce(category, 'Unclassified') as category, count(*)::int as n, round(avg(overall_score))::int as avg, count(*) filter (where status in ('accepted', 'applied'))::int as accepted from jobs where user_id = ${userId} and overall_score is not null and detected_at >= ${since} group by 1 order by avg desc nulls last limit 15`),
    d.execute<{ skill: string; category: string; importance: string; n: number }>(sql`
      select lower(r->>'skillName') as skill, r->>'category' as category, r->>'importance' as importance, count(*)::int as n
      from (select distinct on (job_id) * from job_analyses where user_id = ${userId} and created_at >= ${since} order by job_id, created_at desc) a,
      jsonb_array_elements(a.requirements) r
      group by 1, 2, 3`),
    d.select({ min: schema.jobs.salaryMin, max: schema.jobs.salaryMax, currency: schema.jobs.salaryCurrency, period: schema.jobs.salaryPeriod, category: schema.jobs.category, estimate: schema.jobs.salaryIsEstimate }).from(schema.jobs).where(and(eq(schema.jobs.userId, userId), gte(schema.jobs.detectedAt, since), sql`coalesce(${schema.jobs.salaryMax}, ${schema.jobs.salaryMin}) is not null`)),
    d.select().from(schema.marketSnapshots).where(eq(schema.marketSnapshots.userId, userId)).orderBy(desc(schema.marketSnapshots.day)).limit(90),
    d.select().from(schema.careerPaths).where(and(eq(schema.careerPaths.userId, userId), eq(schema.careerPaths.status, "active"))).orderBy(desc(schema.careerPaths.fitScore)),
    d.select({ n: sql<number>`count(*)::int` }).from(schema.jobSources).where(and(eq(schema.jobSources.userId, userId), eq(schema.jobSources.enabled, true))),
  ]);

  // Skill demand, real gaps vs documentation gaps
  const demand = new Map<string, number>();
  const realGaps = new Map<string, { n: number; must: number }>();
  const cvGaps = new Map<string, number>();
  for (const r of skills.rows) {
    if (!r.skill) continue;
    demand.set(r.skill, (demand.get(r.skill) ?? 0) + r.n);
    if (r.category === "actual_gap") {
      const g = realGaps.get(r.skill) ?? { n: 0, must: 0 };
      g.n += r.n;
      if (r.importance === "must") g.must += r.n;
      realGaps.set(r.skill, g);
    }
    if (r.category === "missing_in_cv") cvGaps.set(r.skill, (cvGaps.get(r.skill) ?? 0) + r.n);
  }
  const top = <T>(m: Map<string, T>, score: (v: T) => number, k = 12) => [...m.entries()].sort((a, b) => score(b[1]) - score(a[1])).slice(0, k);

  // Salaries normalised to monthly PLN, excluding source-side estimates
  const monthly: { v: number; category: string }[] = [];
  for (const s of salaryRows) {
    if (s.estimate) continue;
    const mid = s.min != null && s.max != null ? (Number(s.min) + Number(s.max)) / 2 : Number(s.max ?? s.min);
    const v = convertCurrency(toMonthly(mid, s.period as never), s.currency ?? "PLN", "PLN");
    if (v && v > 1000 && v < 200_000) monthly.push({ v, category: s.category ?? "Unclassified" });
  }
  const all = monthly.map((m) => m.v).sort((a, b) => a - b);
  const byCat = new Map<string, number[]>();
  for (const m of monthly) byCat.set(m.category, [...(byCat.get(m.category) ?? []), m.v]);

  const totalAnalysed = buckets.rows.reduce((a, b) => a + b.n, 0);
  return {
    windowDays,
    sample: { analysedJobs: totalAnalysed, enabledSources: sources[0]?.n ?? 0, salariesDisclosed: all.length },
    statusCounts: Object.fromEntries(statusCounts.map((r) => [r.status, r.n])),
    newLast7Days: newWeek[0]?.n ?? 0,
    bySource: bySource.rows,
    scoreDistribution: Array.from({ length: 10 }, (_, i) => ({ range: `${i * 10}–${i * 10 + 9}`, n: buckets.rows.find((b) => Number(b.bucket) === i + 1)?.n ?? 0 })),
    categories: categories.rows,
    topSkills: top(demand, (v) => v).map(([skill, n]) => ({ skill, n })),
    realGaps: top(realGaps, (v) => v.must * 3 + v.n).map(([skill, v]) => ({ skill, n: v.n, must: v.must })),
    cvGaps: top(cvGaps, (v) => v).map(([skill, n]) => ({ skill, n })),
    salary: {
      currency: "PLN",
      period: "month",
      overall: { p25: quantile(all, 0.25), median: quantile(all, 0.5), p75: quantile(all, 0.75), n: all.length },
      byCategory: [...byCat.entries()].filter(([, v]) => v.length >= 3).map(([category, v]) => {
        const s = v.sort((a, b) => a - b);
        return { category, median: quantile(s, 0.5), n: s.length };
      }),
    },
    trends: snapshots.reverse().map((s) => ({ day: s.day, ...(s.data as Record<string, unknown>) })),
    careerPaths: paths,
  };
}

/** Daily snapshot used for trend charts (market history). */
export async function takeSnapshot(userId: string, day = new Date().toISOString().slice(0, 10)) {
  const d = db();
  const [counts] = await d.execute<{ active: number; seen_today: number; avg_score: number | null }>(sql`
    select count(*) filter (where availability <> 'expired')::int as active,
           count(*) filter (where detected_at::date = ${day}::date)::int as seen_today,
           round(avg(overall_score) filter (where detected_at >= now() - interval '7 days'))::int as avg_score
    from jobs where user_id = ${userId}`).then((r) => r.rows);
  const skills = await d.execute<{ skill: string; n: number }>(sql`
    select lower(r->>'skillName') as skill, count(*)::int as n
    from job_analyses a, jsonb_array_elements(a.requirements) r
    where a.user_id = ${userId} and a.created_at >= now() - interval '30 days'
    group by 1 order by 2 desc limit 15`);
  const data = { active: counts?.active ?? 0, seenToday: counts?.seen_today ?? 0, avgScore7d: counts?.avg_score ?? null, topSkills: Object.fromEntries(skills.rows.map((r) => [r.skill, r.n])) };
  await d.insert(schema.marketSnapshots).values({ userId, day, data }).onConflictDoUpdate({ target: [schema.marketSnapshots.userId, schema.marketSnapshots.day], set: { data } });
  return data;
}

export async function aiUsage(userId: string, sinceDays = 30) {
  const since = days(sinceDays);
  const rows = await db().execute<{ day: string; module: string; model: string; calls: number; cached: number; errors: number; input: number; output: number; cache_read: number; cost: number }>(sql`
    select to_char(created_at::date, 'YYYY-MM-DD') as day, module, model, count(*)::int as calls,
      count(*) filter (where status = 'cached')::int as cached, count(*) filter (where status in ('error','refused','budget_blocked'))::int as errors,
      sum(input_tokens)::int as input, sum(output_tokens)::int as output, sum(cache_read_tokens)::int as cache_read, round(sum(cost_usd)::numeric, 4)::float as cost
    from ai_calls where user_id = ${userId} and created_at >= ${since} group by 1, 2, 3 order by 1 desc`);
  return rows.rows;
}
