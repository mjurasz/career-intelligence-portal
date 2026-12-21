import { route } from "@/lib/api";
import { feedbackHistory, getPreferences } from "@/server/application/preference-service";
import { preferenceInsights } from "@/server/ai/modules";

export const POST = route(async (_req, { userId }) => {
  const history = await feedbackHistory(userId);
  if (history.length < 3) return { insights: ["Not enough feedback yet – accept or reject at least 3 offers."], suggestions: [] };
  const lines = history.map((h) => `${h.action}${h.reasonCode ? ` (${h.reasonCode})` : ""}: ${h.title} @ ${h.company ?? "?"} [${h.category ?? "?"}, ${h.workModel}, score ${h.score ?? "?"}]${h.note ? ` – ${h.note}` : ""}`).join("\n");
  const { data } = await preferenceInsights(userId, lines, JSON.stringify(await getPreferences(userId)));
  return data;
});
