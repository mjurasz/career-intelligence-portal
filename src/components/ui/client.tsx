"use client";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/format";

export function Dialog({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; description?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <DialogPrimitive.Content className={cn("fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[95vw] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border bg-card p-5 shadow-xl", wide ? "max-w-3xl" : "max-w-lg")}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <DialogPrimitive.Title className="text-base font-semibold">{title}</DialogPrimitive.Title>
              {description ? <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close className="rounded p-1 hover:bg-muted" aria-label="Close"><X className="h-4 w-4" /></DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function Tabs({ tabs, defaultValue }: { tabs: { value: string; label: React.ReactNode; content: React.ReactNode }[]; defaultValue?: string }) {
  return (
    <TabsPrimitive.Root defaultValue={defaultValue ?? tabs[0]?.value}>
      <TabsPrimitive.List className="mb-4 flex gap-1 overflow-x-auto border-b">
        {tabs.map((t) => (
          <TabsPrimitive.Trigger key={t.value} value={t.value} className="-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground data-[state=active]:border-primary data-[state=active]:text-foreground">
            {t.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {tabs.map((t) => (
        <TabsPrimitive.Content key={t.value} value={t.value}>{t.content}</TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}

/** fetch wrapper for mutations: JSON, error surfacing, router refresh. */
export function useApi() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const call = React.useCallback(
    async <T = unknown,>(url: string, init: { method?: string; json?: unknown; form?: FormData; refresh?: boolean } = {}): Promise<T | null> => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(url, {
          method: init.method ?? (init.json || init.form ? "POST" : "GET"),
          headers: init.json !== undefined ? { "Content-Type": "application/json" } : undefined,
          body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
        });
        const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
        if (!res.ok) {
          const msg = data?.issues ? `${data.error}: ${data.issues.map((i: { path: string; message: string }) => `${i.path} ${i.message}`).join("; ")}` : (data?.error ?? `HTTP ${res.status}`);
          setError(msg);
          return null;
        }
        if (init.refresh !== false) router.refresh();
        return data as T;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Network error");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [router],
  );
  return { call, busy, error, setError };
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return <p role="alert" className="mt-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>;
}

/** Re-renders the server page every `seconds` while `active` (used for queued AI work). */
export function AutoRefresh({ active, seconds = 5 }: { active: boolean; seconds?: number }) {
  const router = useRouter();
  React.useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [active, seconds, router]);
  return null;
}

export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = React.useState("");
  const add = () => {
    const parts = draft.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setDraft("");
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border bg-card px-2 py-1">
      {value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs">
          {v}
          <button type="button" aria-label={`remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="text-muted-foreground hover:text-foreground">×</button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        placeholder={placeholder}
        className="min-w-[8rem] flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}
