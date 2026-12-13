// Load only in the isolated test server. No provider network requests are forwarded.
const assert = require("node:assert/strict");
assert.equal(process.env.DATABASE_URL, "postgres://qa@127.0.0.1:55437/pilot_qa");
process.env.GROQ_API_KEY = "gsk_local_pilot_fixture_only";
process.env.GEMINI_API_KEY = "local_pilot_fixture_only";
process.env.PII_REDACTION = "false";
process.env.WORKER_POLL_INTERVAL_SECONDS = "3600";
const localFetch = globalThis.fetch;
globalThis.fetch = async (resource, options) => {
  const url = new URL(resource.url ?? resource);
  if (["localhost", "127.0.0.1"].includes(url.hostname)) return localFetch(resource, options);
  if (url.hostname === "api.groq.com") {
    const recording = options.body.get("url");
    assert.match(recording, /^https:\/\/example\.test\/(scored|limited)\.wav$/);
    const text = "Please explain the recent payment on my account. I need confirmation of the next billing date. " +
      "Reach me at pilot+qa@example.test or +91 98765 43210 for the details. " +
      (recording.includes("limited") ? "Limited case." : "Scored case.");
    return Response.json({ text, language: "en", duration: 30,
      segments: [{ start: 2, end: 26, text }], words: [{ start: 4, end: 5, word: "hidden@example.test" }] });
  }
  assert.equal(url.hostname, "generativelanguage.googleapis.com");
  const raw = options.body;
  assert.doesNotMatch(raw, /@example\.test|98765|43210|8005550199|Private Agent|private-note|example\.test\/|hidden@/i);
  const payload = JSON.parse(raw);
  const system = payload.system_instruction.parts[0].text;
  const user = payload.contents[0].parts[0].text;
  for (const part of [system, user]) {
    assert.match(part, /\[EMAIL_REDACTED\]/);
    assert.match(part, /\[PHONE_REDACTED\]/);
  }
  assert.match(user, /\[2\.0s-26\.0s\]/);
  assert.match(system, /"start":2,"end":26/);
  assert.match(user, /id=criterion_0/);
  const limited = user.includes("Limited case.");
  const output = {
    call_summary: system.includes('"test":true') ? "Studio mock passed" : "Worker mock passed",
    parameter_results: Array.from({ length: 5 }, (_, i) => ({
      parameter_id: i === 0 ? "criterion_0" : "P" + i, parameter_name: "Criterion " + i,
      status: i < 3 ? "PASS" : limited ? "UNABLE_TO_EVALUATE" : "FAIL",
      max_score: 10, earned_score: i < 3 ? 10 : 0, confidence: 0.95,
      evidence: [{ quote: "Please explain the recent payment", start_seconds: 2, end_seconds: 6 }],
    })),
  };
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }] });
};
