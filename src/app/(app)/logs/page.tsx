import { and, desc, eq, isNull, or } from "drizzle-orm";
import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { formatDateTime } from "@/lib/format";
import { db, schema } from "@/server/infrastructure/db/client";
import { Badge, Card, CardBody, CardHeader, PageHeader } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ level?: string }> }) {
  const userId = await requireUserId();
  const { level } = await searchParams;
  const { t, locale } = await serverDict();
  const pl = locale === "pl";
  const scope = or(eq(schema.systemEvents.userId, userId), isNull(schema.systemEvents.userId));
  const [events, calls] = await Promise.all([
    db().select().from(schema.systemEvents).where(level ? and(scope, eq(schema.systemEvents.level, level)) : scope).orderBy(desc(schema.systemEvents.createdAt)).limit(300),
    db().select().from(schema.aiCalls).where(eq(schema.aiCalls.userId, userId)).orderBy(desc(schema.aiCalls.createdAt)).limit(50),
  ]);
  const tone = (l: string) => (l === "error" ? "red" : l === "warn" ? "amber" : "outline") as "red" | "amber" | "outline";
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader
        title={t.nav.logs}
        description={pl ? "Logi nie zawierają treści CV, danych kontaktowych ani sekretów." : "Logs never contain CV content, contact data or secrets."}
        actions={<div className="flex gap-1 text-sm">{["", "info", "warn", "error"].map((l) => <a key={l} href={l ? `/logs?level=${l}` : "/logs"} className={`rounded-md border px-2.5 py-1 ${(level ?? "") === l ? "bg-accent font-medium" : "hover:bg-muted"}`}>{l || (pl ? "wszystkie" : "all")}</a>)}</div>}
      />
      <Card>
        <CardHeader title={pl ? "Zdarzenia systemowe" : "System events"} />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full text-xs">
            <tbody>{events.map((e) => (
              <tr key={e.id} className="border-t align-top">
                <td className="whitespace-nowrap px-4 py-1.5 text-muted-foreground">{formatDateTime(e.createdAt, locale)}</td>
                <td><Badge tone={tone(e.level)}>{e.level}</Badge></td>
                <td className="whitespace-nowrap">{e.component}</td>
                <td><span className="font-medium">{e.event}</span> – {e.message}{Object.keys(e.context).length > 0 && <code className="ml-1 text-[10px] text-muted-foreground">{JSON.stringify(e.context).slice(0, 300)}</code>}</td>
              </tr>
            ))}</tbody>
          </table>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Ostatnie wywołania AI" : "Recent AI calls"} />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground"><tr><th className="px-4 py-2">{pl ? "Czas" : "Time"}</th><th>{pl ? "Moduł" : "Module"}</th><th>Prompt</th><th>Model</th><th>Status</th><th className="text-right">in/out</th><th className="text-right">ms</th><th className="pr-4 text-right">USD</th></tr></thead>
            <tbody>{calls.map((c) => (
              <tr key={c.id} className="border-t">
                <td className="whitespace-nowrap px-4 py-1.5 text-muted-foreground">{formatDateTime(c.createdAt, locale)}</td><td>{c.module}</td><td>{c.promptVersion}</td><td>{c.model}</td>
                <td><Badge tone={c.status === "ok" ? "green" : c.status === "cached" ? "blue" : "red"}>{c.status}</Badge>{c.errorCode ? <span className="ml-1 text-rose-600">{c.errorCode}</span> : null}</td>
                <td className="text-right tabular-nums">{c.inputTokens}/{c.outputTokens}</td><td className="text-right tabular-nums">{c.latencyMs}</td><td className="pr-4 text-right tabular-nums">{Number(c.costUsd).toFixed(4)}</td>
              </tr>
            ))}</tbody>
          </table>
        </CardBody>
      </Card>
    </div>
  );
}
