import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { currentUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { Sidebar } from "@/components/layout/sidebar";
import { db, schema } from "@/server/infrastructure/db/client";
import { isAiConfigured } from "@/server/ai/gateway";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const user = await db().query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!user) redirect("/login");
  const { t, locale } = await serverDict();
  const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.gapQuestions).where(and(eq(schema.gapQuestions.userId, userId), eq(schema.gapQuestions.status, "open")));
  return (
    <div className="md:flex">
      <Sidebar t={t} locale={locale} openQuestions={n} aiConfigured={isAiConfigured()} />
      <main className="min-w-0 flex-1 px-4 py-5 md:px-8 md:py-6">{children}</main>
    </div>
  );
}
