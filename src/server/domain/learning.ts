/**
 * User preference learning. Feedback (accept / reject + reason) nudges weights per dimension
 * value with exponential decay, so recent behaviour matters more and nothing becomes absolute.
 * Locked (manually set) preferences are never changed. Exploration jobs are never penalised.
 */
import type { RejectionReason } from "./types";

export type LearnedDimension = "role_family" | "industry" | "work_model" | "seniority" | "company" | "city";

export interface LearnedPreference {
  dimension: LearnedDimension | string;
  value: string;
  weight: number; // -1..1
  evidenceCount: number;
  locked: boolean;
}

export interface FeedbackJob {
  category: string | null;
  industry: string | null;
  workModel: string;
  seniority: string | null;
  companyName: string | null;
  city: string | null;
}

export interface Signal {
  dimension: LearnedDimension;
  value: string;
  delta: number;
}

const DECAY = 0.9;

const keyOf = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

export function signalsFromFeedback(action: "accepted" | "rejected", job: FeedbackJob, reason?: RejectionReason | null): Signal[] {
  const s: Signal[] = [];
  const push = (dimension: LearnedDimension, value: string | null | undefined, delta: number) => {
    if (keyOf(value)) s.push({ dimension, value: keyOf(value), delta });
  };
  if (action === "accepted") {
    push("role_family", job.category, 0.3);
    push("industry", job.industry, 0.2);
    push("work_model", job.workModel === "unknown" ? null : job.workModel, 0.1);
    push("seniority", job.seniority, 0.15);
    return s;
  }
  switch (reason) {
    case "role_not_interesting":
    case "skills_mismatch":
      push("role_family", job.category, -0.3);
      break;
    case "industry":
      push("industry", job.industry, -0.4);
      break;
    case "company":
      push("company", job.companyName, -0.6);
      break;
    case "work_model":
      push("work_model", job.workModel === "unknown" ? null : job.workModel, -0.3);
      break;
    case "location":
      push("city", job.city, -0.3);
      break;
    case "seniority_too_low":
    case "seniority_too_high":
      push("seniority", job.seniority, -0.35);
      break;
    default:
      // salary / contract / duplicate / other: not attributed to a dimension value (handled by explicit preferences)
      break;
  }
  return s;
}

export function applySignal(current: LearnedPreference | undefined, signal: Signal): LearnedPreference {
  if (current?.locked) return current;
  const prev = current?.weight ?? 0;
  const weight = Math.max(-1, Math.min(1, prev * DECAY + signal.delta));
  return {
    dimension: signal.dimension,
    value: signal.value,
    weight: Math.round(weight * 1000) / 1000,
    evidenceCount: (current?.evidenceCount ?? 0) + 1,
    locked: false,
  };
}

/** Reverses a signal that was applied by mistake (the user moved the offer back out of Accepted / Rejected). */
export function undoSignal(current: LearnedPreference | undefined, signal: Signal): LearnedPreference | undefined {
  if (!current || current.locked) return current;
  const weight = Math.max(-1, Math.min(1, current.weight - signal.delta));
  return { ...current, weight: Math.round(weight * 1000) / 1000, evidenceCount: Math.max(0, current.evidenceCount - 1) };
}

const IMPACT: Record<LearnedDimension, number> = { role_family: 6, industry: 4, company: 8, work_model: 3, seniority: 4, city: 3 };

/** Score delta (±10 max) applied on top of the objective overall score for ranking only. */
export function personalizationDelta(job: FeedbackJob, prefs: LearnedPreference[], isExploration: boolean): { delta: number; reasons: string[] } {
  const lookup = new Map(prefs.map((p) => [`${p.dimension}:${p.value}`, p]));
  let delta = 0;
  const reasons: string[] = [];
  const pairs: [LearnedDimension, string | null][] = [
    ["role_family", job.category],
    ["industry", job.industry],
    ["company", job.companyName],
    ["work_model", job.workModel],
    ["seniority", job.seniority],
    ["city", job.city],
  ];
  for (const [dim, value] of pairs) {
    const p = lookup.get(`${dim}:${keyOf(value)}`);
    if (!p || Math.abs(p.weight) < 0.05) continue;
    const d = p.weight * IMPACT[dim];
    delta += d;
    reasons.push(`${dim} "${p.value}" ${d > 0 ? "+" : ""}${d.toFixed(1)}`);
  }
  delta = Math.max(-10, Math.min(10, delta));
  if (isExploration && delta < 0) {
    reasons.push("exploration slot: negative personalisation ignored");
    delta = 0;
  }
  return { delta: Math.round(delta), reasons };
}

/**
 * A job is an exploration candidate when its role family has no learned evidence yet but its
 * objective score is reasonable – this keeps space for discovering new career paths.
 */
export function isExplorationCandidate(category: string | null, overall: number, prefs: LearnedPreference[]): boolean {
  if (!category || overall < 55) return false;
  const p = prefs.find((x) => x.dimension === "role_family" && x.value === keyOf(category));
  return !p || p.evidenceCount === 0;
}
