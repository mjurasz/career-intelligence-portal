import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { getLearnedPreferences, getPreferences } from "@/server/application/preference-service";
import { PreferencesClient } from "@/components/settings/preferences-client";

export const dynamic = "force-dynamic";

export default async function PreferencesPage() {
  const userId = await requireUserId();
  const { t, locale } = await serverDict();
  const [prefs, learned] = await Promise.all([getPreferences(userId), getLearnedPreferences(userId)]);
  return <PreferencesClient t={t} locale={locale} prefs={prefs} learned={JSON.parse(JSON.stringify(learned))} />;
}
