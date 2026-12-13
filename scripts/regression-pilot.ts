import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { db, pool } from "@/db";
import { agents, auditParameters, campaigns, clients, promptTemplates, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth";
import { canAccessMenu } from "@/lib/navigation";

const origin = "http://127.0.0.1:3096";
async function request(path: string, cookie: string, data?: FormData | object, expected = 200) {
  const multipart = data instanceof FormData;
  const response = await fetch(origin + path, {
    method: data ? "POST" : "GET",
    headers: { cookie, ...(!multipart && data ? { "Content-Type": "application/json" } : {}) },
    body: multipart ? data : data ? JSON.stringify(data) : undefined,
    redirect: "manual",
  });
  assert.equal(response.status, expected, path + " returned " + response.status);
  return response;
}

async function tenant() {
  const code = randomUUID().slice(0, 10);
  const [client] = await db.insert(clients).values({
    code, name: "Client admin@example.test", balanceAmount: "100", costPerSuccessfulAudit: "4",
  }).returning();
  const clientId = client.id;
  const password = randomUUID();
  const email = code + "@example.test";
  const [admin] = await db.insert(users).values({
    name: "Pilot Admin", clientId, email, passwordHash: hashPassword(password), role: "CLIENT_ADMIN",
  }).returning();
  const [campaign] = await db.insert(campaigns).values({ clientId, name: "Campaign 8005550199" }).returning();
  await db.insert(agents).values({ clientId, name: "Private Agent", externalId: "EMP1" });
  const [prompt] = await db.insert(promptTemplates).values({
    clientId, name: "Pilot", active: true, status: "ACTIVE",
    systemInstructions: "{{client_name}} {{campaign_name}} {{segments}} {{transcript}} {{audio_metrics}} {{vad}} {{call_metadata}} {{audit_parameters}} {{language}}",
    businessContext: "Contact support@example.test",
  }).returning();
  await db.insert(auditParameters).values(Array.from({ length: 5 }, (_, i) => ({
    clientId, code: i === 0 ? "8005550199" : "P" + i, name: "Criterion " + i, instructions: "Verify contact at 8005550199",
  })));
  const login = await request("/api/auth/login", "", { email, password });
  return { clientId, admin, campaign, prompt, cookie: login.headers.get("set-cookie")!.split(";")[0] };
}

async function main() {
  assert.equal(process.env.DATABASE_URL, "postgres://qa@127.0.0.1:55437/pilot_qa");
  const a = await tenant();
  const b = await tenant();
  const id = a.clientId;
  const post = (path: string, data: object, status = 200) => request(path, a.cookie, data, status);
  assert.ok(canAccessMenu("CLIENT_ADMIN", null, "coaching"));
  assert.ok(!canAccessMenu("VIEWER", null, "coaching"));
  await db.update(users).set({ menuAccess: ["dashboard"] }).where(eq(users.id, a.admin.id));
  const rule = { action: "rule", enabled: true, cutoff: 75 };
  await post("/api/coaching", rule, 403);
  await db.update(users).set({ menuAccess: ["dashboard", "calls", "coaching", "upload", "prompts", "activity", "wallet"] }).where(eq(users.id, a.admin.id));
  await post("/api/coaching", rule);
  assert.match(await (await request("/dashboard", a.cookie)).text(), /href="\/coaching"/);
  console.log("PASS menu and role enforcement");

  const requestId = randomUUID();
  function csv(invalid = false) {
    const form = new FormData();
    form.set("clientId", id);
    form.set("campaignId", a.campaign.id);
    form.set("requestId", requestId);
    form.set("auditLimit", "2");
    const data = "recording_url,agent_id,agent_name,disposition\ninvalid,EMP1,,\n" +
      (invalid ? "" : "https://example.test/scored.wav,EMP1,Private Agent,private-note\nhttps://example.test/limited.wav,EMP1,Private Agent,private-note\n");
    form.set("file", new File([data], "private-note@example.test.csv", { type: "text/csv" }));
    return form;
  }
  const events = () => pool`select entity_id,detail from activity_logs where client_id=${id} and action='UPLOAD_IMPORTED'`;
  await post("/api/uploads/commit", csv(true), 422);
  await post("/api/uploads/preview", csv());
  assert.equal((await events()).length, 0);
  const imports = await Promise.all([1, 2].map(async () => (await post("/api/uploads/commit", csv())).json()));
  assert.equal(imports[0].batchId, imports[1].batchId);
  assert.equal(imports.filter((item) => item.replayed).length, 1);
  const log = await events();
  assert.equal(log.length, 1);
  assert.equal(log[0].entity_id, imports[0].batchId);
  assert.deepEqual(log[0].detail, { campaignId: a.campaign.id, imported: 2, invalid: 1, total: 3, duplicates: 0 });
  assert.match(await (await request("/activity?action=UPLOAD_IMPORTED", a.cookie)).text(), /UPLOAD IMPORTED/);
  console.log("PASS invalid CSV, preview, concurrent import, safe event and filter");

  for (const stage of ["transcription", "audit"]) {
    const result = await (await post("/api/queue", { action: "tick", limit: 2 })).json();
    assert.equal(result.succeeded, 2, stage + " " + JSON.stringify(result));
  }
  const rows = await pool`select c.id, c.status,c.score,a.summary,a.coverage,t.transcript from calls c
    join audits a on a.id=c.latest_audit_id join transcriptions t on t.call_id=c.id
    where c.client_id=${id} order by a.coverage desc`;
  assert.equal(rows.length, 2);
  const [scored, limited] = rows;
  for (const row of rows) {
    assert.match(row.transcript, /pilot\+qa@example.test/);
    assert.equal(row.summary, "Worker mock passed");
  }
  assert.equal(scored.status, "COMPLETED");
  assert.equal(scored.score, 60);
  assert.equal(limited.coverage, 60);
  assert.equal(limited.status, "AUDIT_REVIEW_REQUIRED");
  assert.equal(limited.score, null);
  const studioPath = "/api/prompts/" + a.prompt.id + "/test";
  const studio = await (await post(studioPath, { callId: scored.id })).json();
  assert.ok(studio.output.parameter_results.some((row: { parameter_id: string }) => row.parameter_id === "8005550199"));
  assert.equal(studio.output.call_summary, "Studio mock passed");
  assert.doesNotMatch(studio.compiledPrompt, /@example\.test|98765|8005550199/);
  await request(studioPath, b.cookie, { callId: scored.id }, 403);
  console.log("PASS mocked worker and Studio outbound privacy, scored and 60% coverage paths");

  const tasks = () => pool`select call_id from coaching_tasks where client_id=${id}`;
  assert.equal((await tasks()).length, 0);
  const review = { action: "manual-review", decision: "APPROVED", finalScore: 68, reason: "Synthetic reviewer approval" };
  await Promise.all([1, 2].map(() => post("/api/calls/" + scored.id + "/action", review)));
  const created = await tasks();
  assert.equal(created.length, 1);
  assert.equal(created[0].call_id, scored.id);
  await request("/api/coaching", b.cookie, { action: "create", callId: scored.id }, 403);
  const lowPage = await (await request("/calls/" + limited.id, a.cookie)).text();
  assert.match(lowPage, /Human review required/);
  assert.match(lowPage, /No final score is published/);
  for (const row of rows) {
    const path = "/api/calls/" + row.id + "/report";
    await request(path, b.cookie, undefined, 403);
    const pdf = await request(path, a.cookie);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    assert.ok((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount() > 0);
  }
  console.log("PASS repeated reviewer approval, single task, pending call and both PDFs");
  const ledger = await pool`select call_id,amount from call_cost_ledger where client_id=${id}`;
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].call_id, scored.id);
  assert.equal(Number(ledger[0].amount), 4);
  const walletPage = await (await request("/wallet", a.cookie)).text();
  assert.match(walletPage, /<td[^>]*>Audit processing charge:/);
  assert.match(walletPage, /Charged once per call after a final score/);
  assert.doesNotMatch(walletPage, /<td[^>]*>Successful audit/);
  const [wallet] = await pool`select balance_amount from clients where id=${id}`;
  assert.equal(Number(wallet.balance_amount), 96);
  assert.equal((await events()).length, 1);
  const [other] = await pool`select balance_amount from clients where id=${b.clientId}`;
  assert.equal(Number(other.balance_amount), 100);
  assert.equal((await pool`select id from activity_logs where client_id=${b.clientId} and action='UPLOAD_IMPORTED'`).length, 0);
  console.log("PASS INR 100 -> 96, one debit, zero pending charges, tenant isolation");
  await Promise.all([1, 2].map(() => post("/api/calls/" + limited.id + "/action", review)));
  assert.equal((await pool`select id from call_cost_ledger where call_id=${limited.id}`).length, 1);
  console.log("PASS subsequent reviewer completion charged once");
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
