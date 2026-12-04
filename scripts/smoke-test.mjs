#!/usr/bin/env node
/**
 * End-to-end smoke test against a running AuditPulse AI instance.
 *
 * Usage:
 *   APP_URL=http://localhost:3000 node scripts/smoke-test.mjs
 *
 * Optional env:
 *   SMOKE_ADMIN_EMAIL, SMOKE_ADMIN_PASSWORD  (default: bootstrap admin)
 *   SMOKE_CLIENT_EMAIL, SMOKE_CLIENT_PASSWORD (tenant-isolation check)
 *
 * The test is safe on a fresh install: it skips client-scoped checks when no
 * client exists yet, and never creates demo data.
 */
const APP_URL = process.env.APP_URL || "http://localhost:3000";
const ADMIN_EMAIL = process.env.SMOKE_ADMIN_EMAIL || "admin@auditpulse.ai";
const ADMIN_PASSWORD = process.env.SMOKE_ADMIN_PASSWORD || "Admin#2026";
const results = [];
const pass = (name, detail = "") => results.push({ name, ok: true, detail });
const fail = (name, detail = "") => results.push({ name, ok: false, detail });
const skip = (name, detail = "") => results.push({ name, ok: true, detail: `skipped${detail ? ` — ${detail}` : ""}` });

async function login(email, password) {
  const res = await fetch(`${APP_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`login failed for ${email}: HTTP ${res.status}`);
  return res.headers.get("set-cookie")?.split(";")[0] || "";
}

async function main() {
  const adminCookie = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  pass("super admin login");

  let clientCookie = "";
  if (process.env.SMOKE_CLIENT_EMAIL && process.env.SMOKE_CLIENT_PASSWORD) {
    clientCookie = await login(process.env.SMOKE_CLIENT_EMAIL, process.env.SMOKE_CLIENT_PASSWORD);
    pass("client login");
  } else {
    skip("client login", "SMOKE_CLIENT_* not set");
  }

  const health = await fetch(`${APP_URL}/api/health`).then((r) => r.json());
  health.ok ? pass("health check") : fail("health check", JSON.stringify(health));

  const queue = await fetch(`${APP_URL}/api/queue`, { headers: { cookie: adminCookie } }).then((r) => r.json());
  queue.stats && typeof queue.stats.total === "number" ? pass("queue stats", `total ${queue.stats.total}`) : fail("queue stats");

  const settings = await fetch(`${APP_URL}/api/settings`, { headers: { cookie: adminCookie } }).then((r) => r.json());
  settings.integrations?.stt?.mode
    ? pass("integration status", `STT ${settings.integrations.stt.mode} / Gemini ${settings.integrations.gemini.mode}`)
    : fail("integration status");

  const clientsRes = await fetch(`${APP_URL}/api/crud/clients`, { headers: { cookie: adminCookie } }).then((r) => r.json());
  const clients = Array.isArray(clientsRes) ? clientsRes : [];
  Array.isArray(clientsRes) ? pass("client list", `${clients.length} clients`) : fail("client list");
  const first = clients[0];

  if (clientCookie && first) {
    const crossTenant = await fetch(`${APP_URL}/api/calls?clientId=${first.id}`, { headers: { cookie: clientCookie } }).then((r) => r.json());
    const leaked = (crossTenant.calls || []).some((c) => c.clientId && c.clientId !== first.id);
    leaked ? fail("tenant isolation", "cross-tenant calls leaked") : pass("tenant isolation");
  } else {
    skip("tenant isolation", "needs a client login and at least one client");
  }

  if (first) {
    const form = new FormData();
    form.append("clientId", first.id);
    form.append("file", new Blob(["Recording Link,External Call ID\nnot-a-url,TEST-DUP-1\n"], { type: "text/csv" }), "smoke.csv");
    const preview = await fetch(`${APP_URL}/api/uploads/preview`, { method: "POST", headers: { cookie: adminCookie }, body: form }).then((r) => r.json());
    preview.summary?.invalid >= 1 ? pass("upload validation", "invalid URL detected") : fail("upload validation", JSON.stringify(preview).slice(0, 200));
  } else {
    skip("upload validation", "no client exists yet");
  }

  const tick = await fetch(`${APP_URL}/api/queue`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: adminCookie },
    body: JSON.stringify({ action: "tick", limit: 2 }),
  }).then((r) => r.json());
  typeof tick.claimed === "number" ? pass("worker tick", `claimed ${tick.claimed}`) : fail("worker tick");

  if (first) {
    const report = await fetch(`${APP_URL}/api/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ type: "CLIENT_PERFORMANCE", format: "CSV", clientId: first.id }),
    }).then((r) => r.json());
    if (report.report?.id) {
      const csv = await fetch(`${APP_URL}/api/reports/${report.report.id}/download`, { headers: { cookie: adminCookie } });
      const text = await csv.text();
      csv.ok && text.includes("Calls") ? pass("report export", `${report.report.rows} rows`) : fail("report export");
    } else {
      fail("report generation", JSON.stringify(report).slice(0, 200));
    }
  } else {
    skip("report export", "no client exists yet");
  }

  const noKey = await fetch(`${APP_URL}/api/v1/calls`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  noKey.status === 401 ? pass("API auth enforced") : fail("API auth enforced", `HTTP ${noKey.status}`);

  console.log("\nAuditPulse AI smoke test\n========================");
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error("Smoke test aborted:", error.message);
  process.exit(1);
});
