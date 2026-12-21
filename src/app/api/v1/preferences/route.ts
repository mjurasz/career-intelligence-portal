import { body, route } from "@/lib/api";
import { PreferencesSchema } from "@/lib/schemas";
import { getLearnedPreferences, getPreferences, savePreferences } from "@/server/application/preference-service";

export const GET = route(async (_req, { userId }) => ({ preferences: await getPreferences(userId), learned: await getLearnedPreferences(userId) }));
export const PUT = route(async (req, { userId }) => savePreferences(userId, await body(req, PreferencesSchema)));
