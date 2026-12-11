"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Info, Loader2, X } from "lucide-react";
import { cn } from "@/lib/format";

export { cn, formatDate, formatNumber, formatDuration, formatCurrency } from "@/lib/format";

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "outline" | "subtle";
  size?: "sm" | "md" | "lg" | "icon";
  loading?: boolean;
};

const buttonVariants: Record<string, string> = {
  primary: "bg-brand text-white hover:bg-brand-ink shadow-sm disabled:opacity-60",
  secondary: "bg-surface-2 text-ink border border-line hover:bg-surface-3",
  outline: "border border-line-strong text-ink hover:bg-surface-2",
  ghost: "text-muted hover:text-ink hover:bg-surface-2",
  subtle: "bg-brand-soft text-brand-ink hover:brightness-95",
  danger: "bg-danger text-white hover:brightness-95",
};

const buttonSizes: Record<string, string> = {
  sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
  md: "h-9.5 px-4 text-sm rounded-lg gap-2",
  lg: "h-11 px-5 text-sm rounded-xl gap-2",
  icon: "h-9 w-9 rounded-lg justify-center",
};

export function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
  target,
  download,
}: {
  href: string;
  variant?: keyof typeof buttonVariants;
  size?: keyof typeof buttonSizes;
  className?: string;
  children: React.ReactNode;
  target?: string;
  download?: boolean;
}) {
  return (
    <Link
      href={href}
      target={target}
      download={download}
      prefetch={download ? false : undefined}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-colors",
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
    >
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Surfaces                                                            */
/* ------------------------------------------------------------------ */

export function Card({ className, children }: { className?: string; children?: React.ReactNode }) {
  return <section className={cn("rounded-xl border border-line bg-surface shadow-[var(--shadow-sm)]", className)}>{children}</section>;
}

export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5", className)}>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold tracking-tight text-ink">{title}</h3>
        {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  breadcrumb?: { label: string; href?: string }[];
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        {breadcrumb?.length ? (
          <nav className="mb-1.5 flex items-center gap-1.5 text-xs text-muted" aria-label="Breadcrumb">
            {breadcrumb.map((b, i) => (
              <span key={`${b.label}-${i}`} className="flex items-center gap-1.5">
                {b.href ? (
                  <Link className="hover:text-ink" href={b.href}>
                    {b.label}
                  </Link>
                ) : (
                  <span>{b.label}</span>
                )}
                {i < breadcrumb.length - 1 ? <ChevronRight className="h-3 w-3" /> : null}
              </span>
            ))}
          </nav>
        ) : null}
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

type Tone = "neutral" | "brand" | "success" | "warn" | "danger" | "info";
const tones: Record<Tone, string> = {
  neutral: "bg-surface-3 text-ink-soft border-line",
  brand: "bg-brand-soft text-brand-ink border-transparent",
  success: "bg-success-soft text-success border-transparent",
  warn: "bg-warn-soft text-warn border-transparent",
  danger: "bg-danger-soft text-danger border-transparent",
  info: "bg-info-soft text-info border-transparent",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  COMPLETED: "success",
  ACTIVE: "success",
  RELIABLE: "success",
  PASS: "success",
  IMPORTED: "success",
  SENT: "success",
  RESOLVED: "success",
  APPROVED: "success",
  AUDITING: "info",
  TRANSCRIBING: "info",
  QUEUED: "info",
  AUDIT_QUEUED: "info",
  UPLOADED: "info",
  VALIDATING: "info",
  TRANSCRIPTION_COMPLETED: "info",
  TRANSCRIPTION_REVIEW_REQUIRED: "warn",
  AUDIT_REVIEW_REQUIRED: "warn",
  NOT_AUDITABLE: "warn",
  INSUFFICIENT_CONVERSATION: "warn",
  REVIEW_REQUIRED: "warn",
  NEEDS_REVIEW: "warn",
  PENDING: "warn",
  PARTIAL: "warn",
  PENDING_APPROVAL: "warn",
  ACKNOWLEDGED: "info",
  DRAFT: "neutral",
  INACTIVE: "neutral",
  PAUSED: "neutral",
  ARCHIVED: "neutral",
  CANCELLED: "neutral",
  NOT_APPLICABLE: "neutral",
  UNABLE_TO_EVALUATE: "warn",
  FAILED: "danger",
  FAIL: "danger",
  SUSPENDED: "danger",
  CRITICAL: "danger",
  HIGH: "danger",
  OPEN: "danger",
  MEDIUM: "warn",
  LOW: "neutral",
};

export function StatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  const value = (status || "UNKNOWN").toUpperCase();
  const tone = STATUS_TONES[value] || "neutral";
  return <Badge tone={tone} className={className}>{value === "AUDIT_QUEUED" ? "QUEUED" : value === "AUDITING" ? "PROCESSING" : value.replace(/_/g, " ")}</Badge>;
}

export function ScoreBadge({ score, band }: { score: number | null | undefined; band?: string | null }) {
  if (score === null || score === undefined) return <Badge tone="neutral">Not scored</Badge>;
  const tone: Tone = score >= 90 ? "success" : score >= 80 ? "brand" : score >= 70 ? "warn" : "danger";
  return (
    <Badge tone={tone} className="font-mono">
      {Math.round(score * 10) / 10}
      {band ? <span className="font-sans opacity-70">· {band}</span> : null}
    </Badge>
  );
}

/* ------------------------------------------------------------------ */
/* Form controls                                                       */
/* ------------------------------------------------------------------ */

const fieldBase =
  "w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink placeholder:text-muted/70 transition focus:border-brand focus:bg-surface focus:outline-none disabled:opacity-60";

export function Input({ className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cn(fieldBase, "h-9.5", className)} />;
}

export function Textarea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cn(fieldBase, "min-h-24 leading-relaxed", className)} />;
}

export function Select({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cn(fieldBase, "h-9.5 pr-8", className)}>
      {children}
    </select>
  );
}

export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="flex items-center gap-1 text-xs font-medium text-ink-soft">
        {label}
        {required ? <span className="text-danger">*</span> : null}
      </span>
      {children}
      {error ? <span className="block text-[11px] text-danger">{error}</span> : hint ? <span className="block text-[11px] text-muted">{hint}</span> : null}
    </label>
  );
}

export function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-soft">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-line-strong accent-[var(--brand)]"
      />
      <span>{label}</span>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Stat card                                                           */
/* ------------------------------------------------------------------ */

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "brand",
  href,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const body = (
    <div className="group flex h-full flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-sm)] transition hover:border-line-strong hover:shadow-[var(--shadow-md)]">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted">{label}</p>
        {icon ? <span className={cn("grid h-7 w-7 place-items-center rounded-lg border", tones[tone])}>{icon}</span> : null}
      </div>
      <div>
        <p className="text-2xl font-semibold tracking-tight text-ink">{value}</p>
        {sub ? <p className="mt-1 text-[11px] text-muted">{sub}</p> : null}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full">
      {body}
    </Link>
  ) : (
    body
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg" | "xl";
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  const widths = { md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" };
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto p-4 sm:py-8" role="dialog" aria-modal="true">
      <button className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]" aria-label="Close dialog" onClick={onClose} />
      <div className={cn("animate-fade relative z-10 flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-lg)] sm:max-h-[calc(100dvh-4rem)]", widths[size])}>
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}


/* ------------------------------------------------------------------ */
/* Feedback                                                            */
/* ------------------------------------------------------------------ */

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <div className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-muted">{icon || <Info className="h-5 w-5" />}</div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {description ? <p className="max-w-md text-xs text-muted">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-md", className)} />;
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function ProgressBar({ value, tone = "brand", label }: { value: number; tone?: "brand" | "success" | "danger" | "warn"; label?: string }) {
  const colors = { brand: "bg-brand", success: "bg-success", danger: "bg-danger", warn: "bg-warn" };
  return (
    <div className="space-y-1">
      {label ? (
        <div className="flex justify-between text-[11px] text-muted">
          <span>{label}</span>
          <span>{Math.round(value)}%</span>
        </div>
      ) : null}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
        <div className={cn("h-full rounded-full transition-all", colors[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

type Toast = { id: number; title: string; description?: string; tone: "success" | "error" | "info" };
type ToastContextValue = { push: (t: Omit<Toast, "id">) => void };
const ToastContext = createContext<ToastContextValue>({ push: () => undefined });

export function useToast() {
  const ctx = useContext(ToastContext);
  return {
    success: useCallback((title: string, description?: string) => ctx.push({ title, description, tone: "success" }), [ctx]),
    error: useCallback((title: string, description?: string) => ctx.push({ title, description, tone: "error" }), [ctx]),
    info: useCallback((title: string, description?: string) => ctx.push({ title, description, tone: "info" }), [ctx]),
  };
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((toast: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6000);
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="animate-slide pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line bg-surface p-3 shadow-[var(--shadow-lg)]"
            role="status"
          >
            <span
              className={cn(
                "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full",
                t.tone === "success" ? "bg-success-soft text-success" : t.tone === "error" ? "bg-danger-soft text-danger" : "bg-info-soft text-info",
              )}
            >
              {t.tone === "success" ? <Check className="h-3 w-3" /> : t.tone === "error" ? <AlertTriangle className="h-3 w-3" /> : <Info className="h-3 w-3" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-ink">{t.title}</p>
              {t.description ? <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t.description}</p> : null}
            </div>
            <button
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="rounded p-0.5 text-muted hover:text-ink"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* Tabs + pagination                                                   */
/* ------------------------------------------------------------------ */

export function TabsNav({ tabs, active, basePath }: { tabs: { key: string; label: string }[]; active: string; basePath: string }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line pb-px">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={`${basePath}?tab=${tab.key}`}
          className={cn(
            "relative whitespace-nowrap rounded-t-lg px-3 py-2 text-xs font-medium transition",
            active === tab.key ? "text-brand-ink after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand" : "text-muted hover:bg-surface-2 hover:text-ink",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  basePath,
  params,
}: {
  page: number;
  pageSize: number;
  total: number;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const build = (p: number) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) query.set(k, v);
    });
    query.set("page", String(p));
    return `${basePath}?${query.toString()}`;
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-muted">
      <span>
        Showing {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex items-center gap-1">
        <Link
          aria-disabled={page <= 1}
          className={cn("inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5", page <= 1 ? "pointer-events-none opacity-40" : "hover:bg-surface-2")}
          href={build(Math.max(1, page - 1))}
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Link>
        <span className="px-2 font-medium text-ink">
          {page} / {totalPages}
        </span>
        <Link
          aria-disabled={page >= totalPages}
          className={cn("inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5", page >= totalPages ? "pointer-events-none opacity-40" : "hover:bg-surface-2")}
          href={build(Math.min(totalPages, page + 1))}
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : null}
      {copied ? "Copied" : label}
    </Button>
  );
}

export function CodeBlock({ code, className }: { code: string; className?: string }) {
  return (
    <pre className={cn("overflow-x-auto rounded-lg border border-line bg-surface-2 p-3 font-mono text-[11px] leading-relaxed text-ink-soft", className)}>
      <code>{code}</code>
    </pre>
  );
}



