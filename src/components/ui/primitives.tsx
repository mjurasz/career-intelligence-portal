import * as React from "react";
import { cn } from "@/lib/format";

export function Button({ variant = "default", size = "md", className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "outline" | "ghost" | "danger" | "secondary"; size?: "sm" | "md" | "icon" }) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap",
        size === "sm" ? "h-7 px-2.5 text-xs" : size === "icon" ? "h-8 w-8" : "h-9 px-3.5",
        variant === "default" && "bg-primary text-primary-foreground hover:opacity-90",
        variant === "secondary" && "bg-muted hover:bg-accent",
        variant === "outline" && "border bg-card hover:bg-muted",
        variant === "ghost" && "hover:bg-muted",
        variant === "danger" && "bg-rose-600 text-white hover:bg-rose-700",
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-lg border bg-card", className)} {...props} />;
}
export function CardHeader({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 border-b px-4 py-3", className)}>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
export function CardBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-4", className)} {...props} />;
}

export function Badge({ tone = "default", className, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: "default" | "green" | "blue" | "amber" | "red" | "violet" | "outline" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium leading-none",
        tone === "default" && "bg-muted text-muted-foreground",
        tone === "outline" && "border text-muted-foreground",
        tone === "green" && "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        tone === "blue" && "bg-sky-500/12 text-sky-700 dark:text-sky-300",
        tone === "amber" && "bg-amber-500/15 text-amber-800 dark:text-amber-300",
        tone === "red" && "bg-rose-500/12 text-rose-700 dark:text-rose-300",
        tone === "violet" && "bg-violet-500/12 text-violet-700 dark:text-violet-300",
        className,
      )}
      {...props}
    />
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn("h-9 w-full rounded-md border bg-card px-3 text-sm placeholder:text-muted-foreground", className)} {...props} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn("w-full rounded-md border bg-card px-3 py-2 text-sm placeholder:text-muted-foreground", className)} {...props} />;
});
export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn("h-9 rounded-md border bg-card px-2 text-sm", className)} {...props} />;
}
export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1 block text-xs font-medium text-muted-foreground", className)} {...props} />;
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <Label>{label}</Label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </Card>
  );
}

export function Alert({ tone = "info", children, className }: { tone?: "info" | "warn" | "error"; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-md border px-3 py-2 text-sm", tone === "info" && "border-sky-500/30 bg-sky-500/5", tone === "warn" && "border-amber-500/40 bg-amber-500/5", tone === "error" && "border-rose-500/40 bg-rose-500/5", className)}>
      {children}
    </div>
  );
}

export function ScoreBadge({ score, size = "md" }: { score: number | null | undefined; size?: "sm" | "md" | "lg" }) {
  const color = score == null ? "text-muted-foreground border-border" : score >= 80 ? "text-emerald-600 dark:text-emerald-400 border-emerald-500/50" : score >= 65 ? "text-sky-600 dark:text-sky-400 border-sky-500/50" : score >= 50 ? "text-amber-600 dark:text-amber-400 border-amber-500/50" : "text-rose-600 dark:text-rose-400 border-rose-500/50";
  return (
    <span className={cn("inline-flex items-center justify-center rounded-full border-2 font-semibold tabular-nums", color, size === "sm" ? "h-7 w-7 text-[11px]" : size === "lg" ? "h-14 w-14 text-lg" : "h-9 w-9 text-xs")} title="Overall fit">
      {score == null ? "–" : score}
    </span>
  );
}

export function Bar({ value, className }: { value: number | null; className?: string }) {
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      {value != null && <div className={cn("h-full rounded-full", value >= 80 ? "bg-emerald-500" : value >= 65 ? "bg-sky-500" : value >= 50 ? "bg-amber-500" : "bg-rose-500")} style={{ width: `${Math.max(2, value)}%` }} />}
    </div>
  );
}
