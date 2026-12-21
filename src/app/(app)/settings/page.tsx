import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { getSettings, getUser } from "@/server/application/user-service";
import { SettingsClient } from "@/components/settings/settings-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const userId = await requireUserId();
  const { t, locale } = await serverDict();
  const [user, settings] = await Promise.all([getUser(userId), getSettings(userId)]);
  return <SettingsClient t={t} locale={locale} user={{ email: user!.email, displayName: user!.displayName }} notifications={settings.notifications} smtpConfigured={Boolean(process.env.SMTP_URL)} />;
}
