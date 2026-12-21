"use client";
import { useState } from "react";
import type { AiModule, AiSettings } from "@/server/domain/types";
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, Select } from "@/components/ui/primitives";
import { ErrorText, useApi } from "@/components/ui/client";

export function AiSettingsClient({ locale, initial, modules, models }: { locale: string; initial: AiSettings; modules: AiModule[]; models: string[] }) {
  const pl = locale === "pl";
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { call, busy, error } = useApi();
  const num = (k: keyof AiSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) });
  return (
    <Card>
      <CardHeader title={pl ? "Ustawienia AI" : "AI settings"} actions={<Button size="sm" disabled={busy} onClick={async () => { setSaved(false); if (await call("/api/v1/settings/ai", { method: "PUT", json: s })) setSaved(true); }}>{pl ? "Zapisz" : "Save"}</Button>} />
      <CardBody className="space-y-4">
        {saved && <Alert>{pl ? "Zapisano" : "Saved"}</Alert>}
        <ErrorText error={error} />
        <div className="grid gap-4 md:grid-cols-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} /> {pl ? "AI włączone" : "AI enabled"}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.redactContactData} onChange={(e) => setS({ ...s, redactContactData: e.target.checked })} /> {pl ? "Usuwaj dane kontaktowe przed wysłaniem do AI" : "Strip contact data before sending to AI"}</label>
          <span />
          <Field label={pl ? "Budżet miesięczny (USD)" : "Monthly budget (USD)"}><Input type="number" min={0} step={1} value={s.monthlyBudgetUsd} onChange={num("monthlyBudgetUsd")} /></Field>
          <Field label={pl ? "Budżet dzienny (USD)" : "Daily budget (USD)"}><Input type="number" min={0} step={0.5} value={s.dailyBudgetUsd} onChange={num("dailyBudgetUsd")} /></Field>
          <Field label={pl ? "Równoległe wywołania" : "Concurrent calls"}><Input type="number" min={1} max={8} value={s.maxConcurrency} onChange={num("maxConcurrency")} /></Field>
          <Field label={pl ? "Min. trafność klasyfikacji do pełnej analizy" : "Min. classification relevance for full matching"} hint={pl ? "Tańszy model odsiewa oferty przed droższą analizą." : "A cheaper model screens offers before the costlier analysis."}><Input type="number" min={0} max={100} value={s.minPrefilterRelevance} onChange={num("minPrefilterRelevance")} /></Field>
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">{pl ? "Moduł" : "Module"}</th><th>Model</th><th>Effort</th><th>Max tokens</th></tr></thead>
          <tbody>
            {modules.map((m) => {
              const c = s.modules[m];
              const upd = (patch: Partial<typeof c>) => setS({ ...s, modules: { ...s.modules, [m]: { ...c, ...patch } } });
              return (
                <tr key={m} className="border-t">
                  <td className="py-1.5 text-xs">{m}</td>
                  <td><Select aria-label={`${m} model`} value={c.model} onChange={(e) => upd({ model: e.target.value })} className="h-8 w-48">{models.map((x) => <option key={x}>{x}</option>)}</Select></td>
                  <td><Select aria-label={`${m} effort`} value={c.effort} onChange={(e) => upd({ effort: e.target.value as typeof c.effort })} className="h-8 w-28">{["low", "medium", "high", "xhigh", "max"].map((x) => <option key={x}>{x}</option>)}</Select></td>
                  <td><Input aria-label={`${m} max tokens`} type="number" min={500} max={64000} step={500} value={c.maxTokens} onChange={(e) => upd({ maxTokens: Number(e.target.value) })} className="h-8 w-28" /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}
