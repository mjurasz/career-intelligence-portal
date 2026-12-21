import { z } from "zod";
import { DEFAULT_SEARCH_PREFERENCES, SENIORITY_LEVELS, WORK_MODELS } from "@/server/domain/types";

export const EntrySchema = z.object({ type: z.enum(["experience", "education", "certification", "language", "project"]), data: z.record(z.string(), z.unknown()) });

export const PreferencesSchema = z.object({
  desiredRoles: z.array(z.string().max(100)).max(30),
  excludedKeywords: z.array(z.string().max(60)).max(50),
  requiredKeywords: z.array(z.string().max(60)).max(30),
  locations: z.array(z.string().max(60)).max(20),
  homeCity: z.string().max(60).nullable(),
  maxCommuteKm: z.number().min(0).max(500).nullable(),
  workModels: z.array(z.enum(WORK_MODELS)),
  minSalaryMonthly: z.number().min(0).max(1_000_000).nullable(),
  salaryCurrency: z.string().length(3),
  contractTypes: z.array(z.string()),
  seniorityLevels: z.array(z.enum(SENIORITY_LEVELS)),
  industriesPreferred: z.array(z.string()).max(30),
  industriesExcluded: z.array(z.string()).max(30),
  languages: z.array(z.string()).max(10),
  cvLanguage: z.enum(["auto", "pl", "en"]),
  matchThreshold: z.number().min(0).max(100),
  explorationRate: z.number().min(0).max(0.5),
  maxJobAgeDays: z.number().int().min(0).max(365),
}) satisfies z.ZodType<typeof DEFAULT_SEARCH_PREFERENCES>;
