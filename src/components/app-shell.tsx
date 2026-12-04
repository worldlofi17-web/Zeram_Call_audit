"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronLeft, Loader2, LogOut, Menu, Moon, Radar, Sun } from "lucide-react";
import { ToastProvider, cn } from "@/components/ui";
import { PipelineMonitor } from "@/components/pipeline-monitor";
import { ZeramMark } from "@/components/zeram-mark";
import type { MenuKey, Role } from "@/db/schema";
import { MENU_CATALOG, canAccessMenu } from "@/lib/navigation";

const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  CLIENT_ADMIN: "Client Admin",
  QUALITY_ANALYST: "Quality Analyst",
  VIEWER: "Viewer",
};

export function AppShell({
  user,
  children,
  queuePaused,
}: {
  user: { id: string; name: string; email: string; role: Role; clientName: string | null; menuAccess: MenuKey[] | null };
  children: React.ReactNode;
  queuePaused?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("ap-theme");
    const isDark = stored === "dark" || (!stored && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const isCollapsed = localStorage.getItem("ap-sidebar") === "collapsed";
    document.documentElement.classList.toggle("dark", isDark);
    const frame = requestAnimationFrame(() => {
      setDark(isDark);
      setCollapsed(isCollapsed);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMobileOpen(false));
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("ap-theme", next ? "dark" : "light");
  };

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("ap-sidebar", next ? "collapsed" : "expanded");
  };

  const signOut = async () => {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const navGroups = ["Main", "Admin"].map((section) => ({
    section,
    items: MENU_CATALOG.filter((item) => item.group === section && canAccessMenu(user.role, user.menuAccess, item.key)),
  })).filter((g) => g.items.length);

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-14 items-center gap-2 border-b border-white/10 px-3", collapsed && "justify-center px-2")}>
        <Link href="/dashboard" aria-label="ZERAM AuditPulse AI dashboard" className="flex min-w-0 items-center gap-2.5">
          <ZeramMark />
          {!collapsed ? (
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold tracking-tight text-white">ZERAM</span>
              <span className="block truncate text-[10px] uppercase tracking-[0.14em] text-slate-400">AuditPulse AI</span>
            </span>
          ) : null}
        </Link>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
        {navGroups.map((group) => (
          <div key={group.section}>
            {!collapsed ? (
              <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{group.section}</p>
            ) : (
              <div className="mx-auto mb-1.5 h-px w-6 bg-white/10" />
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition",
                        active ? "bg-white/10 font-medium text-white shadow-inner" : "text-slate-400 hover:bg-white/5 hover:text-slate-100",
                        collapsed && "justify-center px-2",
                      )}
                    >
                      <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[#a5b4fc]" : "text-slate-500")} />
                      {!collapsed ? <span className="truncate">{item.label}</span> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-2">
        {!collapsed ? (
          <div className="mb-2 rounded-lg bg-white/5 px-2.5 py-2">
            <p className="truncate text-[11px] font-medium text-white">{user.clientName || "All clients"}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
              <span className={cn("h-1.5 w-1.5 rounded-full", queuePaused ? "bg-amber-400" : "bg-emerald-400")} />
              Worker {queuePaused ? "paused" : "online"} · {ROLE_LABEL[user.role]}
            </p>
          </div>
        ) : null}
        <button
          onClick={signOut}
          disabled={signingOut}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-slate-400 transition hover:bg-white/5 hover:text-white",
            collapsed && "justify-center px-2",
          )}
        >
          {signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          {!collapsed ? <span>Sign out</span> : null}
        </button>
      </div>
    </div>
  );

  return (
    <ToastProvider>
      <PipelineMonitor />
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen shrink-0 bg-[#0b1120] transition-all duration-200 md:block" style={{ width: collapsed ? 64 : 240 }}>
          {sidebar}
        </aside>

        {mobileOpen ? (
          <div className="fixed inset-0 z-40 md:hidden">
            <button aria-label="Close navigation" className="absolute inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
            <aside className="animate-slide absolute left-0 top-0 h-full w-64 bg-[#0b1120] shadow-2xl">{sidebar}</aside>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface/95 px-3 backdrop-blur sm:px-5">
            <button className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </button>
            <button className="hidden rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink md:block" onClick={toggleSidebar} aria-label="Collapse sidebar">
              {collapsed ? <Menu className="h-4.5 w-4.5" /> : <ChevronLeft className="h-4.5 w-4.5" />}
            </button>
            <div className="hidden items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[11px] text-muted sm:flex">
              <Radar className="h-3.5 w-3.5 text-brand" />
              <span className="font-medium text-ink-soft">{user.clientName || "Platform-wide view"}</span>
              <span className="text-line-strong">|</span>
              <span>{ROLE_LABEL[user.role]}</span>
            </div>
            <div className="flex-1" />
            <Link href="/queue" className="hidden items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] text-muted hover:text-ink sm:flex">
              <span className={cn("h-1.5 w-1.5 rounded-full", queuePaused ? "bg-amber-500" : "bg-emerald-500")} />
              Pipeline {queuePaused ? "paused" : "live"}
            </Link>
            <button onClick={toggleTheme} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Toggle theme">
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <div className="flex items-center gap-2 border-l border-line pl-2">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-ink">
                {user.name.split(" ").map((n) => n[0]).slice(0, 2).join("")}
              </span>
              <span className="hidden leading-tight sm:block">
                <span className="block text-xs font-medium text-ink">{user.name}</span>
                <span className="block text-[10px] text-muted">{user.email}</span>
              </span>
              <button onClick={signOut} className="ml-1 rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink md:hidden" aria-label="Sign out">
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </header>
          <main className="min-w-0 flex-1 px-3 py-5 sm:px-5 lg:px-7">{children}</main>
          <footer className="border-t border-line px-5 py-3 text-[10px] text-muted">
            AuditPulse AI by ZERAM · {new Date().getFullYear()}
          </footer>
        </div>
      </div>
    </ToastProvider>
  );
}
