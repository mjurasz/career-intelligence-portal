"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import type { Dict } from "@/lib/i18n";
import type { NotificationSettings } from "@/server/domain/types";
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, PageHeader, Select } from "@/components/ui/primitives";
import { ErrorText, useApi } from "@/components/ui/client";

export function SettingsClient({ t, locale, user, notifications, smtpConfigured }: { t: Dict; locale: string; user: { email: string; displayName: string | null }; notifications: NotificationSettings; smtpConfigured: boolean }) {
  const pl = locale === "pl";
  const router = useRouter();
  const acct = useApi();
  const notif = useApi();
  const pwd = useApi();
  const del = useApi();
  const [n, setN] = useState(notifications);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title={t.nav.settings} />
      {msg && <Alert>{msg}</Alert>}
      <Card>
        <CardHeader title={pl ? "Konto" : "Account"} description={user.email} />
        <CardBody>
          <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await acct.call("/api/v1/account", { method: "PATCH", json: { displayName: new FormData(e.currentTarget).get("displayName") || null } })) setMsg(t.common.saved); }}>
            <div className="flex-1"><Field label={pl ? "Imię i nazwisko (tylko w aplikacji)" : "Display name (in-app only)"}><Input name="displayName" defaultValue={user.displayName ?? ""} /></Field></div>
            <Button type="submit" disabled={acct.busy}>{t.common.save}</Button>
          </form>
          <ErrorText error={acct.error} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Powiadomienia" : "Notifications"} description={smtpConfigured ? undefined : pl ? "SMTP_URL nie jest ustawiony – powiadomienia e-mail są wyłączone; pozostają powiadomienia w aplikacji." : "SMTP_URL is not set – e-mail notifications are disabled; in-app notifications still work."} />
        <CardBody className="space-y-3">
          <Field label="E-mail"><Input type="email" value={n.email ?? ""} onChange={(e) => setN({ ...n, email: e.target.value || null })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={n.highMatchEnabled} onChange={(e) => setN({ ...n, highMatchEnabled: e.target.checked })} /> {pl ? "Powiadamiaj o ofertach powyżej progu dopasowania" : "Notify about offers above the match threshold"}</label>
          <Field label={pl ? "Podsumowanie" : "Digest"}><Select value={n.digest} onChange={(e) => setN({ ...n, digest: e.target.value as NotificationSettings["digest"] })}><option value="off">{pl ? "wyłączone" : "off"}</option><option value="daily">{pl ? "codziennie" : "daily"}</option><option value="weekly">{pl ? "co tydzień" : "weekly"}</option></Select></Field>
          <Button disabled={notif.busy} onClick={async () => { if (await notif.call("/api/v1/settings/notifications", { method: "PUT", json: { ...n, email: n.email ?? "" } })) setMsg(t.common.saved); }}>{t.common.save}</Button>
          <ErrorText error={notif.error} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Zmiana hasła" : "Change password"} />
        <CardBody>
          <form className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end" onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; const fd = new FormData(form); if (await pwd.call("/api/v1/account/password", { json: { current: fd.get("current"), next: fd.get("next") } })) { form.reset(); setMsg(pl ? "Hasło zmienione" : "Password changed"); } }}>
            <Field label={pl ? "Obecne hasło" : "Current password"}><Input name="current" type="password" autoComplete="current-password" required /></Field>
            <Field label={pl ? "Nowe hasło (min. 10 znaków)" : "New password (min. 10 chars)"}><Input name="next" type="password" autoComplete="new-password" minLength={10} required /></Field>
            <Button type="submit" disabled={pwd.busy}>{t.common.save}</Button>
          </form>
          <ErrorText error={pwd.error} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Twoje dane (RODO)" : "Your data (GDPR)"} description={pl ? "Eksport wszystkich danych w formacie JSON lub trwałe usunięcie." : "Export all your data as JSON, or delete it permanently."} />
        <CardBody className="space-y-3">
          <a href="/api/v1/me/export" className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted"><Download className="h-4 w-4" /> {pl ? "Eksportuj wszystkie dane" : "Export all data"}</a>
          <div className="rounded-md border border-rose-500/40 p-3">
            <p className="text-sm font-medium text-rose-700 dark:text-rose-400">{pl ? "Strefa niebezpieczna" : "Danger zone"}</p>
            <p className="mb-2 text-xs text-muted-foreground">{pl ? "Wpisz DELETE, aby potwierdzić. Tej operacji nie można cofnąć." : "Type DELETE to confirm. This cannot be undone."}</p>
            <div className="flex flex-wrap gap-2">
              <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" className="w-32" aria-label="Confirmation" />
              <Button variant="danger" disabled={confirmText !== "DELETE" || del.busy} onClick={async () => { if (await del.call("/api/v1/me", { method: "DELETE", json: { scope: "career", confirm: "DELETE" } })) { setConfirmText(""); setMsg(pl ? "Dane kariery usunięte" : "Career data deleted"); } }}>{pl ? "Usuń dane kariery (CV, profil, oferty)" : "Delete career data (CVs, profile, offers)"}</Button>
              <Button variant="danger" disabled={confirmText !== "DELETE" || del.busy} onClick={async () => { if (await del.call("/api/v1/me", { method: "DELETE", json: { scope: "account", confirm: "DELETE" }, refresh: false })) router.push("/login"); }}>{pl ? "Usuń konto" : "Delete account"}</Button>
            </div>
            <ErrorText error={del.error} />
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
