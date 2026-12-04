import { redirect } from "next/navigation";
import { AudioLines, Bot, FileSpreadsheet, ShieldCheck, Workflow } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { ensureSeeded } from "@/lib/seed";
import { LoginForm } from "@/components/login-form";
import { ZeramMark } from "@/components/zeram-mark";

export const dynamic = "force-dynamic";

const FEATURES = [
  { icon: FileSpreadsheet, title: "Excel ingestion", text: "Column mapping, duplicate detection and persistent jobs." },
  { icon: AudioLines, title: "STT + quality gate", text: "Hallucination and VAD contradiction detection before AI." },
  { icon: Bot, title: "Evidence-bound AI audits", text: "Gemini findings validated against the transcript." },
  { icon: Workflow, title: "Deterministic scoring", text: "Weighted parameters, critical rules, versioned snapshots." },
  { icon: ShieldCheck, title: "Tenant isolation", text: "Every query and export is scoped to the client tenant." },
];

export default async function LoginPage() {
  await ensureSeeded();
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-[#0b1120] p-10 text-white lg:flex">
        <div className="flex items-center gap-2">
          <ZeramMark />
          <div>
            <p className="text-sm font-semibold tracking-tight">ZERAM</p>
            <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">AuditPulse AI</p>
          </div>
        </div>
        <div className="max-w-md space-y-6">
          <div>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight">
              Every call audited.
              <br />
              Every score explainable.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Multi-tenant call quality auditing for BPOs: Excel intake, external speech-to-text, Gemini auditing, deterministic QA scoring, critical alerts and board-ready reports.
            </p>
          </div>
          <ul className="space-y-3">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <li key={f.title} className="flex items-start gap-2.5">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-white/10 text-[#a5b4fc]">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span>
                    <span className="block text-xs font-medium text-white">{f.title}</span>
                    <span className="block text-[11px] text-slate-400">{f.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="text-[10px] leading-relaxed text-slate-500">
          Transcripts are treated as untrusted data. Unreliable transcriptions never trigger misconduct alerts. Sensitive recordings stay behind authenticated,
          tenant-scoped endpoints.
        </p>
      </section>

      <section className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <ZeramMark />
            <div>
              <p className="text-sm font-semibold text-ink">ZERAM</p>
              <p className="text-[10px] uppercase tracking-[0.14em] text-muted">AuditPulse AI</p>
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-md)] sm:p-7">
            <h2 className="text-lg font-semibold tracking-tight text-ink">Sign in to your workspace</h2>
            <p className="mb-5 mt-1 text-xs text-muted">Role-based access · audit actions are logged</p>
            <LoginForm />
          </div>
          <p className="mt-4 text-center text-xs text-muted">AuditPulse AI by ZERAM</p>
        </div>
      </section>
    </main>
  );
}
