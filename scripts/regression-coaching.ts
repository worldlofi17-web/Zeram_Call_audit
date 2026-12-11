import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { db, pool } from "@/db";
import { activityLogs, agents, auditParameterResults, audits, callCostLedger, calls, campaigns, clients, coachingTasks, systemSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth";

const origin = "http://127.0.0.1:3087";
const password = "SyntheticQA#2026";

async function request(path: string, cookie = "", body?: Record<string, unknown> | FormData, status = 200) {
  const multipart = body instanceof FormData;
  const response = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, ...(body && !multipart ? { "Content-Type": "application/json" } : {}) },
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  if (response.status !== status) assert.equal(response.status, status, `${path}: ${(await response.text()).slice(0, 500)}`);
  return response;
}

async function tenant(code: string) {
  const [client] = await db.insert(clients).values({ name: `Synthetic ${code} Support`, code, balanceAmount: "1000", costPerSuccessfulAudit: "7" }).returning();
  const [[campaign], [admin], [lead], [agent], [secondAgent]] = await Promise.all([
    db.insert(campaigns).values({ clientId: client.id, name: "Customer Support" }).returning(),
    db.insert(users).values({ clientId: client.id, role: "CLIENT_ADMIN", name: "Morgan Admin", email: `admin-${code.toLowerCase()}@example.test`, passwordHash: hashPassword(password) }).returning(),
    db.insert(users).values({ clientId: client.id, role: "QUALITY_ANALYST", name: "Alex Lead", email: `lead-${code.toLowerCase()}@example.test`, passwordHash: hashPassword(password) }).returning(),
    db.insert(agents).values({ clientId: client.id, name: "Sam Rivera", externalId: "EMP-001" }).returning(),
    db.insert(agents).values({ clientId: client.id, name: "Jordan Lee", externalId: "EMP-002" }).returning(),
  ]);
  async function login(email: string) {
    const response = await request("/api/auth/login", "", { email, password });
    return response.headers.get("set-cookie")!.split(";")[0];
  }
  return { client, campaign, lead, agent, secondAgent, cookie: await login(admin.email), leadCookie: await login(lead.email) };
}

type Tenant = Awaited<ReturnType<typeof tenant>>;

async function sample(tenant: Tenant, suffix: string, opts: { agentId?: string | null; coverage?: number } = {}) {
  const [call] = await db.insert(calls).values({
    clientId: tenant.client.id, campaignId: tenant.campaign.id, ref: `${tenant.client.code}-${suffix}`,
    agentId: opts.agentId === undefined ? tenant.agent.externalId : opts.agentId, agentName: tenant.agent.name,
    recordingUrl: `https://example.test/${suffix}.wav`, status: "AUDIT_REVIEW_REQUIRED", needsReview: true,
    callDate: new Date(), durationSeconds: 180, score: opts.coverage === undefined ? 64 : null,
  }).returning();
  const [audit] = await db.insert(audits).values({
    clientId: call.clientId, callId: call.id, status: "REVIEW_REQUIRED", needsHumanReview: true,
    coverage: opts.coverage ?? 100, score: call.score, configSnapshot: { scoring: { minCoverage: 70 } },
    summary: "Synthetic billing question. Hindi sample: \u0938\u0947\u0935\u093e. Symbol: \u2713.",
    coaching: ["Practice confirming the request before giving next steps."],
  }).returning();
  await db.update(calls).set({ latestAuditId: audit.id }).where(eq(calls.id, call.id));
  await db.insert(auditParameterResults).values({
    auditId: audit.id, callId: call.id, parameterCode: "CHECK_BACK", parameterName: "Confirm customer request",
    status: "FAIL", earnedScore: 0, maxScore: 10,
    evidence: [{ quote: "Could you confirm the last charge?", start_seconds: 12, end_seconds: 15 }],
  });
  return { call, audit };
}

const review = (cookie: string, id: string, score: number) => request(`/api/calls/${id}/action`, cookie,
  { action: "manual-review", decision: "APPROVED", reason: "Synthetic reviewer finalization", finalScore: score });
const coach = (cookie: string, body: Record<string, unknown>, status = 200) => request("/api/coaching", cookie, body, status);

async function main() {
  assert.equal(process.env.DATABASE_URL, "postgres://qa@127.0.0.1:55437/postgres");
  await db.insert(systemSettings).values({ key: "worker", value: { paused: true } }).onConflictDoNothing();
  const stamp = Date.now().toString(36);
  const a = await tenant(`QA-${stamp}`);
  const b = await tenant(`QB-${stamp}`);
  const [disabled, below, equal, above, low, unmapped, manual] = await Promise.all([
    sample(a, "OFF"), sample(a, "BELOW"), sample(a, "EQUAL"), sample(a, "ABOVE"),
    sample(a, "LOW-COVERAGE", { coverage: 42, agentId: a.secondAgent.externalId }),
    sample(a, "UNMAPPED", { agentId: null }), sample(a, "MANUAL"),
  ]);
  const tasks = () => db.select().from(coachingTasks).where(eq(coachingTasks.clientId, a.client.id));
  await review(a.cookie, disabled.call.id, 68);
  assert.equal((await tasks()).length, 0);
  await coach(a.leadCookie, { action: "rule", enabled: true, cutoff: 75 }, 403);
  await coach(a.cookie, { action: "rule", enabled: true, cutoff: 75 });
  await Promise.all([review(a.cookie, below.call.id, 68), review(a.cookie, below.call.id, 68)]);
  await review(a.cookie, equal.call.id, 75);
  await review(a.cookie, above.call.id, 83);
  await review(a.cookie, unmapped.call.id, 67);
  assert.equal((await tasks()).length, 1);
  const [task] = await tasks();
  assert.equal(task.score, 68);
  assert.equal(task.cutoff, 75);
  assert.equal(task.criteria[0].evidence[0].start_seconds, 12);
  const lowHtml = await (await request("/calls/" + low.call.id, a.cookie)).text();
  assert.match(lowHtml, /No final score is published/);
  assert.match(lowHtml, /below the .*70.* minimum/);
  assert.match(await (await request("/calls/" + unmapped.call.id, a.cookie)).text(), /Link agent to enable coaching/);
  await coach(a.cookie, { action: "create", callId: low.call.id }, 422);
  await coach(a.cookie, { action: "create", callId: unmapped.call.id }, 422);
  await coach(a.cookie, { action: "link", callId: unmapped.call.id, agentId: b.agent.id }, 422);
  await coach(a.cookie, { action: "link", callId: unmapped.call.id, agentId: a.agent.id });
  assert.equal((await tasks()).length, 2);

  await coach(a.cookie, { action: "rule", enabled: false, cutoff: 75 });
  await review(a.cookie, manual.call.id, 66);
  assert.equal((await tasks()).length, 2);
  const manualResult = await (await coach(a.cookie, { action: "create", callId: manual.call.id })).json();
  assert.equal((await (await coach(a.cookie, { action: "create", callId: manual.call.id })).json()).id, manualResult.id);
  const update = { action: "update", id: task.id, plan: "Practice a two-step confirmation, then review the next call.", ownerId: a.lead.id,
    dueDate: "2026-12-10", followUpAuditId: null, completionReason: "", acknowledgeReview: false };
  await coach(a.cookie, { ...update, status: "IN_PROGRESS", ownerId: b.lead.id }, 422);
  await coach(a.cookie, { ...update, status: "IN_PROGRESS" });
  await review(a.cookie, below.call.id, 71);
  let current = (await tasks()).find((row) => row.id === task.id)!;
  assert.equal(current.reviewRequired, true);
  assert.equal(current.score, 68);
  assert.equal(current.plan, update.plan);
  await coach(a.cookie, { ...update, status: "FOLLOW_UP_DUE" });
  await coach(a.cookie, { ...update, status: "COMPLETED" }, 422);
  const later = await sample(a, "FOLLOW-UP");
  await review(a.cookie, later.call.id, 92);
  const other = await sample(b, "PRIVATE");
  await review(b.cookie, other.call.id, 90);
  await coach(a.cookie, { ...update, status: "COMPLETED", followUpAuditId: other.audit.id }, 422);
  await coach(a.cookie, { ...update, status: "COMPLETED", followUpAuditId: later.audit.id, acknowledgeReview: true });
  current = (await tasks()).find((row) => row.id === task.id)!;
  assert.equal(current.status, "COMPLETED");
  assert.equal(current.reviewRequired, false);
  const comparison = await (await request("/coaching?view=completed&task=" + task.id, a.cookie)).text();
  assert.match(comparison, /Follow-up.*92.*100/);
  assert.match(comparison, /Confirm customer request/);
  await coach(b.cookie, { ...update, status: "COMPLETED" }, 403);
  const deniedCall = await (await request("/calls/" + below.call.id, b.cookie)).text();
  assert.doesNotMatch(deniedCall, /Synthetic billing question/);
  await request("/api/calls/" + below.call.id, b.cookie, undefined, 403);
  await request(`/api/calls/${below.call.id}/report`, b.cookie, undefined, 403);
  const inaccessible = await (await request("/coaching?task=" + task.id, b.cookie)).text();
  assert.doesNotMatch(inaccessible, /Could you confirm the last charge/);
  const overview = await (await request("/dashboard", a.cookie)).text();
  assert.match(overview, /Average final QA score/);
  assert.match(overview, /7 scored calls/);
  assert.match(overview, /No final scores/);
  assert.doesNotMatch(overview, /PRIVATE/);
  const events = await db.select().from(activityLogs).where(eq(activityLogs.clientId, a.client.id));
  for (const action of ["COACHING_CREATED", "COACHING_ASSIGNED", "COACHING_STATUS_CHANGED", "COACHING_COMPLETED"]) {
    assert.equal(events.filter((event) => event.action === action && event.entityId === task.id).length,
      action === "COACHING_STATUS_CHANGED" ? 2 : 1);
  }

  const uploadId = crypto.randomUUID();
  function upload() {
    const form = new FormData();
    form.set("clientId", a.client.id);
    form.set("campaignId", a.campaign.id);
    form.set("auditLimit", "3");
    form.set("requestId", uploadId);
    form.set("file", new File([
      "recording_url,external_call_id,agent_id\nhttps://example.test/qa-upload.wav,unique-a,EMP-001\n" +
      "https://example.test/qa-upload.wav,duplicate-a,EMP-001\nhttps://example.test/qa-other.wav,unique-b,EMP-002\n",
    ], "synthetic-coaching.csv", { type: "text/csv" }));
    return form;
  }
  const preview = await (await request("/api/uploads/preview", a.cookie, upload())).json();
  assert.equal(preview.summary.duplicates, 1);
  assert.equal(preview.summary.ready, 2);
  assert.deepEqual(preview.duplicates, [{ rowNumber: 3, duplicateOfRow: 2 }]);
  const results = await Promise.all([request("/api/uploads/commit", a.cookie, upload()), request("/api/uploads/commit", a.cookie, upload())])
    .then((responses) => Promise.all(responses.map((response) => response.json())));
  const [imported, replayed] = results.sort((left, right) => Number(left.replayed) - Number(right.replayed));
  assert.equal(imported.imported, 2);
  assert.equal(imported.batchId, replayed.batchId);
  assert.equal(replayed.replayed, true);
  const repeat = await (await request("/api/uploads/preview", a.cookie, upload())).json();
  assert.equal(repeat.summary.ready, 0);
  assert.equal(repeat.summary.duplicates, 3);
  assert.deepEqual(repeat.eligibleCalls, []);
  assert.deepEqual(repeat.preview.map((row: { duplicate: unknown }) => row.duplicate), [
    { rowNumber: 2, alreadyImported: true }, { rowNumber: 3, alreadyImported: true }, { rowNumber: 4, alreadyImported: true },
  ]);
  const mixedUpload = upload();
  mixedUpload.set("file", new File([
    "recording_url,external_call_id\nhttps://example.test/qa-upload.wav,existing\n" +
    "https://example.test/qa-fresh.wav,fresh\n",
  ], "qa-mixed.csv", { type: "text/csv" }));
  mixedUpload.set("requestId", crypto.randomUUID());
  mixedUpload.set("auditLimit", "1");
  const mixedPreview = await (await request("/api/uploads/preview", a.cookie, mixedUpload)).json();
  assert.equal(mixedPreview.summary.ready, 1);
  assert.equal(mixedPreview.eligibleCalls[0].externalCallId, "fresh");
  assert.equal((await (await request("/api/uploads/commit", a.cookie, mixedUpload)).json()).imported, 1);
  const otherTenantUpload = upload();
  otherTenantUpload.set("clientId", b.client.id);
  const otherPreview = await (await request("/api/uploads/preview", b.cookie, otherTenantUpload)).json();
  assert.equal(otherPreview.summary.ready, 2);
  const logs = await db.select().from(activityLogs).where(eq(activityLogs.entityId, imported.batchId));
  assert.equal(logs.filter((event) => event.action === "UPLOAD_IMPORTED").length, 1);

  const unicodeRef = "QA-" + stamp + "-\u0938\u0947\u0935\u093e";
  assert.throws(() => new Headers({ "Content-Disposition": `attachment; filename="${unicodeRef}-audit-report.pdf"` }), TypeError);
  await db.update(calls).set({ ref: unicodeRef }).where(eq(calls.id, below.call.id));
  const pdf = await request(`/api/calls/${below.call.id}/report`, a.cookie);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(pdf.headers.get("content-disposition") || "", /attachment;.*\.pdf/);
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  assert.ok((await PDFDocument.load(bytes)).getPageCount() > 0);
  await writeFile(".qa-local/single-call-audit.pdf", bytes);
  await review(a.cookie, below.call.id, 71);
  assert.equal((await tasks()).find((row) => row.id === task.id)?.reviewRequired, false);
  const [newAudit] = await db.insert(audits).values({
    clientId: a.client.id, callId: below.call.id, status: "REVIEW_REQUIRED", needsHumanReview: true, score: 69,
  }).returning();
  await db.update(calls).set({ latestAuditId: newAudit.id, status: "AUDIT_REVIEW_REQUIRED", needsReview: true }).where(eq(calls.id, below.call.id));
  await review(a.cookie, below.call.id, 69);
  assert.equal((await tasks()).filter((row) => row.callId === below.call.id).length, 1);
  assert.equal((await tasks()).find((row) => row.id === task.id)?.reviewRequired, true);
  const historical = await (await request(`/calls/${below.call.id}?auditId=${below.audit.id}`, a.cookie)).text();
  assert.match(historical, /Previous audit/);
  assert.match(historical, /Confirm customer request/);
  await db.update(calls).set({ latestAuditId: below.audit.id, score: 71, ref: unicodeRef }).where(eq(calls.id, below.call.id));
  await coach(a.cookie, { ...update, id: manualResult.id, status: "IN_PROGRESS" });
  await coach(a.cookie, { ...update, id: manualResult.id, status: "FOLLOW_UP_DUE" });
  await coach(a.cookie, { ...update, id: manualResult.id, status: "COMPLETED", completionReason: "Reviewed the practice exercise with the agent." });
  await db.update(calls).set({ status: "AUDIT_QUEUED" }).where(eq(calls.id, low.call.id));
  assert.match(await (await request("/calls/" + low.call.id, a.cookie)).text(), />QUEUED</);
  await db.insert(callCostLedger).values({
    clientId: a.client.id, callId: low.call.id, auditId: low.audit.id, amount: "7",
    entryType: "DEBIT", reason: "Successful audit deduction: " + low.call.ref, balanceAfter: "993",
  });
  const wallet = await (await request("/wallet", a.cookie)).text();
  const renderedCells = [...wallet.matchAll(/<td\b[^>]*>([^<]*)<\/td>/g)].map(([, value]) => value.trim());
  assert.ok(renderedCells.includes("Audit processing charge: " + low.call.ref), "Wallet must render the processing-charge label for a pending review");
  assert.ok(!renderedCells.some((value) => value.startsWith("Successful audit deduction:")));
  await db.update(calls).set({ status: "AUDITING" }).where(eq(calls.id, low.call.id));
  assert.match(await (await request("/calls/" + low.call.id, a.cookie)).text(), />PROCESSING</);
  await db.update(calls).set({ status: "AUDIT_REVIEW_REQUIRED" }).where(eq(calls.id, low.call.id));
  await writeFile(".qa-local/browser.json", JSON.stringify({ cookie: a.cookie, completed: task.id, open: (await tasks()).find((row) => row.status === "OPEN")!.id, call: below.call.id, low: low.call.id }));
  console.log("Coaching, Overview, two-tenant isolation, CSV retry/preview, and PDF download passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
