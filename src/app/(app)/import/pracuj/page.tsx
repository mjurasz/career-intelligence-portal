import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { PracujImportClient } from "@/components/sources/pracuj-import-client";

export const dynamic = "force-dynamic";

export default async function PracujImportPage() {
  await requireUserId();
  const { locale } = await serverDict();
  return <PracujImportClient locale={locale} />;
}
