"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import { BarChart3, Bot, Briefcase, Compass, FileText, HelpCircle, LayoutDashboard, LogOut, Menu, Moon, Radio, ScrollText, Settings, SlidersHorizontal, Sun, Languages, X } from "lucide-react";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/format";

const items = [
  { href: "/dashboard", key: "dashboard", icon: LayoutDashboard },
  { href: "/board", key: "board", icon: Briefcase },
  { href: "/questions", key: "questions", icon: HelpCircle },
  { href: "/profile", key: "profile", icon: FileText },
  { href: "/insights", key: "insights", icon: BarChart3 },
  { href: "/sources", key: "sources", icon: Radio },
  { href: "/preferences", key: "preferences", icon: SlidersHorizontal },
  { href: "/ai", key: "ai", icon: Bot },
  { href: "/logs", key: "logs", icon: ScrollText },
  { href: "/settings", key: "settings", icon: Settings },
] as const;

export function Sidebar({ t, locale, openQuestions, aiConfigured }: { t: Dict; locale: string; openQuestions: number; aiConfigured: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 p-2">
      {items.map(({ href, key, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(href + "/");
        return (
          <Link key={href} href={href} onClick={() => setMobileOpen(false)} className={cn("flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm", active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            <Icon className="h-4 w-4" />
            <span className="flex-1">{t.nav[key]}</span>
            {key === "questions" && openQuestions > 0 && <span className="rounded bg-amber-500/20 px-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">{openQuestions}</span>}
            {key === "ai" && !aiConfigured && <span className="h-2 w-2 rounded-full bg-rose-500" title="API key missing" />}
          </Link>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="flex items-center gap-1 border-t p-2">
      <button className="rounded p-2 hover:bg-muted" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
        {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>
      <button
        className="flex items-center gap-1 rounded p-2 text-xs hover:bg-muted"
        aria-label="Switch language"
        onClick={() => {
          document.cookie = `cip_locale=${locale === "pl" ? "en" : "pl"}; path=/; max-age=31536000; samesite=lax`;
          router.refresh();
        }}
      >
        <Languages className="h-4 w-4" /> {locale.toUpperCase()}
      </button>
      <div className="flex-1" />
      <button
        className="rounded p-2 hover:bg-muted"
        aria-label={t.common.logout}
        title={t.common.logout}
        onClick={async () => {
          await fetch("/api/v1/auth/logout", { method: "POST" });
          router.push("/login");
        }}
      >
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background px-3 py-2 md:hidden">
        <button aria-label="Menu" onClick={() => setMobileOpen(true)} className="rounded p-1.5 hover:bg-muted"><Menu className="h-5 w-5" /></button>
        <Compass className="h-4 w-4 text-primary" /><span className="text-sm font-semibold">{t.appName}</span>
      </div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="flex w-64 flex-col border-r bg-background">
            <div className="flex items-center justify-between border-b px-3 py-3"><span className="text-sm font-semibold">{t.appName}</span><button aria-label="Close menu" onClick={() => setMobileOpen(false)}><X className="h-4 w-4" /></button></div>
            {nav}
            {footer}
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileOpen(false)} />
        </div>
      )}
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r md:flex">
        <Link href="/dashboard" className="flex items-center gap-2 border-b px-4 py-3.5">
          <Compass className="h-5 w-5 text-primary" />
          <span className="text-sm font-semibold tracking-tight">{t.appName}</span>
        </Link>
        {nav}
        {footer}
      </aside>
    </>
  );
}
