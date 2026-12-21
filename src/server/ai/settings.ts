/** Default AI configuration: model tiering by task complexity (user-editable on the AI Configuration page). */
import type { AiModule, AiSettings } from "@/server/domain/types";

export const AI_MODULES: AiModule[] = [
  "career_profile_analyzer",
  "job_discovery",
  "job_classification",
  "job_matching",
  "skill_gap",
  "cv_tailoring",
  "career_recommendation",
  "user_preference",
];

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: true,
  monthlyBudgetUsd: 25,
  dailyBudgetUsd: 3,
  maxConcurrency: 2,
  minPrefilterRelevance: 35,
  redactContactData: true,
  modules: {
    // Deep, infrequent tasks → most capable model
    career_profile_analyzer: { model: "claude-opus-5-5", effort: "high", maxTokens: 16000 },
    cv_tailoring: { model: "claude-opus-5-5", effort: "high", maxTokens: 16000 },
    career_recommendation: { model: "claude-opus-5-5", effort: "medium", maxTokens: 8000 },
    // Per-offer analysis → balanced model
    job_matching: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 12000 },
    // High-volume, simple tasks → fastest/cheapest model
    job_classification: { model: "claude-haiku-5-5", effort: "low", maxTokens: 2000 },
    skill_gap: { model: "claude-haiku-5-5", effort: "low", maxTokens: 3000 },
    job_discovery: { model: "claude-haiku-5-5", effort: "low", maxTokens: 3000 },
    user_preference: { model: "claude-haiku-5-5", effort: "low", maxTokens: 3000 },
  },
};

export const AVAILABLE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"];

export function mergeAiSettings(stored: Partial<AiSettings> | null | undefined): AiSettings {
  return {
    ...DEFAULT_AI_SETTINGS,
    ...(stored ?? {}),
    modules: { ...DEFAULT_AI_SETTINGS.modules, ...(stored?.modules ?? {}) },
  };
}
