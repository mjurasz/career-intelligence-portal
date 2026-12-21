import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { getProfile, listDocuments } from "@/server/application/profile-service";
import { isAiConfigured } from "@/server/ai/gateway";
import { ProfileClient } from "@/components/profile/profile-client";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const userId = await requireUserId();
  const { t, locale } = await serverDict();
  const [p, docs] = await Promise.all([getProfile(userId), listDocuments(userId)]);
  return <ProfileClient t={t} locale={locale} aiConfigured={isAiConfigured()} data={JSON.parse(JSON.stringify({ ...p, documents: docs }))} />;
}
