import { z } from "zod";
import { body, route } from "@/lib/api";
import { getSettings, updateAiSettings } from "@/server/application/user-service";
import { AI_MODULES, AVAILABLE_MODELS, mergeAiSettings } from "@/server/ai/settings";
import { isAiConfigured } from "@/server/ai/gateway";

const ModuleCfg = z.object({ model: z.enum(AVAILABLE_MODELS as [string, ...string[]]), effort: z.enum(["low", "medium", "high", "xhigh", "max"]), maxTokens: z.number().int().min(500).max(64000) });

export const GET = route(async (_req, { userId }) => ({ ai: mergeAiSettings((await getSettings(userId)).ai), configured: isAiConfigured(), models: AVAILABLE_MODELS }));
export const PUT = route(async (req, { userId }) => {
  const b = await body(req, z.object({
    enabled: z.boolean(),
    monthlyBudgetUsd: z.number().min(0).max(10000),
    dailyBudgetUsd: z.number().min(0).max(1000),
    maxConcurrency: z.number().int().min(1).max(8),
    minPrefilterRelevance: z.number().min(0).max(100),
    redactContactData: z.boolean(),
    modules: z.object(Object.fromEntries(AI_MODULES.map((m) => [m, ModuleCfg])) as Record<(typeof AI_MODULES)[number], typeof ModuleCfg>),
  }));
  return updateAiSettings(userId, b as never);
});
