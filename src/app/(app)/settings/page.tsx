import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SystemSettingsPanel } from "@/components/integrations";
import { AuditEligibilitySettings } from "@/components/audit-eligibility";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireMenu("settings", ["SUPER_ADMIN", "CLIENT_ADMIN"]);
  return (
    <div className="animate-fade">
      <PageHeader
        title="System settings"
        description="Platform defaults, retention, PII redaction, notification delivery and the security posture enforced independently of client-editable prompts."
        breadcrumb={[{ label: "Administration" }, { label: "Settings" }]}
      />
      <SystemSettingsPanel role={user.role} />
      <AuditEligibilitySettings role={user.role} />
      {user.role === "SUPER_ADMIN" ? <div className="mt-4 rounded-xl border border-line bg-surface p-4">
        <h2 className="text-sm font-semibold text-ink">Environment configuration</h2>
        <p className="mt-1 text-[11px] text-muted">
          Secrets are read exclusively from backend environment variables and are never returned by configuration APIs. Set{" "}
          <code className="font-mono">GROQ_API_KEY</code>, <code className="font-mono">GEMINI_API_KEY</code>, <code className="font-mono">GEMINI_MODEL</code>,{" "}
          <code className="font-mono">SMTP_*</code>, <code className="font-mono">JWT_SECRET</code> and <code className="font-mono">DATABASE_URL</code> on the server.
          Without STT/Gemini keys the platform runs in clearly-labelled simulation mode so the entire workflow can be exercised locally.
        </p>
        <div className="mt-3 grid gap-2 text-[10.5px] text-muted sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["STT concurrency", "STT_MAX_CONCURRENCY (default 1)"],
            ["Worker polling", "WORKER_POLL_INTERVAL_SECONDS"],
            ["Retries", "MAX_JOB_RETRIES"],
            ["Upload limit", "MAX_UPLOAD_SIZE_MB"],
            ["Worker token", "WORKER_TOKEN for /api/internal/worker"],
            ["PII redaction", "PII_REDACTION=true (default)"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-line bg-surface-2 px-2 py-1.5">
              <p className="font-medium text-ink-soft">{k}</p>
              <p className="font-mono text-[9.5px]">{v}</p>
            </div>
          ))}
        </div>
      </div> : null}
    </div>
  );
}
