"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Compass } from "lucide-react";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

export function LoginForm({ locale }: { locale: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pl = locale === "pl";
  return (
    <Card className="w-full max-w-sm p-6">
      <div className="mb-6 flex items-center gap-2">
        <Compass className="h-6 w-6 text-primary" />
        <div>
          <h1 className="text-base font-semibold">Career Intelligence Portal</h1>
          <p className="text-xs text-muted-foreground">{pl ? "Zaloguj się, aby kontynuować" : "Sign in to continue"}</p>
        </div>
      </div>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const fd = new FormData(e.currentTarget);
          const res = await fetch("/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }) });
          setBusy(false);
          if (!res.ok) {
            setError((await res.json().catch(() => null))?.error ?? "Login failed");
            return;
          }
          const next = params.get("next");
          // Keep the fragment: the Pracuj.pl browser import carries its data there.
          router.push(next && next.startsWith("/") && !next.startsWith("//") ? next + window.location.hash : "/dashboard");
          router.refresh();
        }}
      >
        <div>
          <Label htmlFor="email">E-mail</Label>
          <Input id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <div>
          <Label htmlFor="password">{pl ? "Hasło" : "Password"}</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? "…" : pl ? "Zaloguj" : "Sign in"}</Button>
      </form>
      <p className="mt-4 text-[11px] text-muted-foreground">{pl ? "Konto tworzysz poleceniem" : "Create the account with"} <code>npm run user:create</code></p>
    </Card>
  );
}
