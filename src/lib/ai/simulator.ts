import type { AiAuditOutput, AiParameterResult, AiViolation, AudioMetrics, SttResponse, TranscriptSegment } from "@/lib/audit-engine";

/**
 * Simulation providers are used ONLY when external credentials are absent.
 * They exist so the platform can be evaluated end-to-end locally, and every
 * artifact they create is flagged with `isSimulated` in the database and UI.
 */

function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pick<T>(arr: T[], seed: number): T {
  return arr[seed % arr.length];
}

type Scenario = { lines: { speaker: string; text: string }[]; intent: string; outcome: string; sentiment: string };

const SCENARIOS: Scenario[] = [
  {
    intent: "Billing dispute about a duplicate charge",
    outcome: "resolved",
    sentiment: "neutral",
    lines: [
      { speaker: "unknown", text: "Thank you for calling Northwind support, this is Priya. How may I help you today?" },
      { speaker: "unknown", text: "Hi, I can see here that your invoice was charged twice this month. Let me verify your account details first." },
      { speaker: "unknown", text: "Yes, I have verified the account using your registered email and the last four digits of the order." },
      { speaker: "unknown", text: "I completely understand the frustration, and I apologise for the inconvenience caused." },
      { speaker: "unknown", text: "I have raised the refund for the duplicate charge of one thousand two hundred rupees. It will reflect in three to five business days." },
      { speaker: "unknown", text: "I am also sending you a confirmation email with the reference number. Is there anything else I can help you with?" },
      { speaker: "unknown", text: "Thank you for your patience, have a wonderful day." },
    ],
  },
  {
    intent: "Delivery delay on an urgent order",
    outcome: "resolved",
    sentiment: "negative",
    lines: [
      { speaker: "unknown", text: "Good afternoon, thank you for contacting Helix Care. My name is Rohan, how can I assist?" },
      { speaker: "unknown", text: "I understand your order was expected yesterday and has not arrived yet. I am checking the courier status now." },
      { speaker: "unknown", text: "The shipment is delayed at the local hub. I am escalating it to priority delivery and the courier will call you within two hours." },
      { speaker: "unknown", text: "You are right to be unhappy about this. As an apology we have credited a delivery voucher to your account." },
      { speaker: "unknown", text: "Let me confirm the callback number on file so the courier can reach you today." },
      { speaker: "unknown", text: "Thank you for your patience. The case reference is on its way by SMS. Is there anything else I can do?" },
    ],
  },
  {
    intent: "Loan repayment query and hardship discussion",
    outcome: "follow_up_required",
    sentiment: "mixed",
    lines: [
      { speaker: "unknown", text: "Hello, this is Vertex Financial services. Am I speaking with the registered borrower?" },
      { speaker: "unknown", text: "This call is regarding the overdue instalment. Please confirm your date of birth for verification." },
      { speaker: "unknown", text: "You have missed two instalments. I can offer a restructure if you share your current employment situation." },
      { speaker: "unknown", text: "I need to make you aware that continued non-payment may affect your credit profile." },
      { speaker: "unknown", text: "I cannot guarantee waiver of charges, but I will raise a hardship request to the review team." },
      { speaker: "unknown", text: "Someone will contact you within two working days with the outcome. Please keep the reference number." },
    ],
  },
  {
    intent: "Technical issue with router connectivity",
    outcome: "resolved",
    sentiment: "neutral",
    lines: [
      { speaker: "unknown", text: "Thank you for calling technical support, my name is Ananya. May I have your registered number please?" },
      { speaker: "unknown", text: "I can see the line is active but the router has not synced since the power cut. Let us run a quick reset together." },
      { speaker: "unknown", text: "Please hold while I check the line diagnostics. Thank you for waiting." },
      { speaker: "unknown", text: "The diagnostics show a stable signal now. Please reconnect the device and try loading a page." },
      { speaker: "unknown", text: "Great, the connection is working. I will note this on the ticket and if it drops again we will replace the router." },
      { speaker: "unknown", text: "Thank you for your patience, is there anything else I can help you with?" },
    ],
  },
];

export type SimulatedCallMeta = {
  ref?: string | null;
  durationSeconds?: number | null;
  language?: string | null;
  agentName?: string | null;
  scenario?: string | null;
};

export function simulateTranscription(meta: SimulatedCallMeta): SttResponse {
  const seed = hash(`${meta.ref || "call"}|${meta.agentName || "agent"}`);
  const scenario = SCENARIOS[seed % SCENARIOS.length];
  const requestedDuration = Number(meta.durationSeconds) || 0;
  const duration = requestedDuration > 0 ? requestedDuration : 210 + (seed % 120);

  if (requestedDuration > 0 && requestedDuration < 30) {
    const text = "Hello, good afternoon.";
    const speech = Math.max(1, Math.round(requestedDuration * 0.8 * 10) / 10);
    return {
      call_id: `sim-short-${(seed % 1_000_000).toString(16)}-${seed % 97}`,
      status: "completed",
      language: meta.language && meta.language !== "auto" ? meta.language : "en",
      transcript: text,
      segments: [
        {
          start: 0.4,
          end: Math.max(0.4, Math.round(requestedDuration * 10) / 10),
          speaker: "unknown",
          text,
          avg_logprob: -0.2,
          needs_review: false,
          words: text.split(/\s+/).map((word, index, words) => ({
            word,
            start: Math.round((0.4 + (speech / words.length) * index) * 10) / 10,
            end: Math.round((0.4 + (speech / words.length) * (index + 1)) * 10) / 10,
            probability: 0.9,
          })),
        },
      ],
      vad: {
        speech_segments: [{ start: 0.4, end: speech }],
        non_speech_segments: [{ start: 0, end: 0.4 }, { start: speech, end: requestedDuration }],
        longest_non_speech_seconds: Math.max(0.4, Math.round((requestedDuration - speech) * 10) / 10),
        non_speech_count_over_3_seconds: 0,
        non_speech_count_over_5_seconds: 0,
        non_speech_count_over_10_seconds: 0,
      },
      audio_metrics: {
        duration_seconds: requestedDuration,
        speech_duration_seconds: speech,
        non_speech_duration_seconds: Math.max(0, Math.round((requestedDuration - speech) * 10) / 10),
        speech_percentage: Math.round((speech / requestedDuration) * 1000) / 10,
        non_speech_percentage: Math.round(((requestedDuration - speech) / requestedDuration) * 1000) / 10,
        word_count: 3,
        words_per_minute: Math.round((3 / requestedDuration) * 60 * 10) / 10,
        initial_non_speech_seconds: 0.4,
        final_non_speech_seconds: Math.max(0, Math.round((requestedDuration - speech) * 10) / 10),
      },
      processing_time_seconds: 2,
      database_saved: false,
      __scenario: "Short greeting with no substantive conversation",
    } as SttResponse;
  }

  const segments: TranscriptSegment[] = [];
  let clock = 3.2;
  scenario.lines.forEach((line, idx) => {
    const words = line.text.split(" ");
    const segDuration = Math.max(4, Math.round((words.length / 2.6) * 10) / 10);
    const wordsWithTimes = words.map((w, wi) => ({
      word: w,
      start: Math.round((clock + (segDuration / words.length) * wi) * 10) / 10,
      end: Math.round((clock + (segDuration / words.length) * (wi + 1)) * 10) / 10,
      probability: 0.82 + ((seed + wi + idx) % 15) / 100,
    }));
    segments.push({
      start: Math.round(clock * 10) / 10,
      end: Math.round((clock + segDuration) * 10) / 10,
      speaker: "unknown",
      text: line.text,
      avg_logprob: -0.18 - ((seed + idx) % 7) / 20,
      needs_review: false,
      words: wordsWithTimes,
    });
    clock += segDuration + 1.8 + ((seed + idx) % 4) * 0.5;
  });

  const speech = Math.round(Math.min(duration, clock) * 0.86 * 10) / 10;
  const wordCount = scenario.lines.join(" ").split(/\s+/).length;
  const metrics: AudioMetrics = {
    duration_seconds: Math.round(duration * 10) / 10,
    speech_duration_seconds: speech,
    non_speech_duration_seconds: Math.round((duration - speech) * 10) / 10,
    speech_percentage: Math.round((speech / duration) * 1000) / 10,
    non_speech_percentage: Math.round(((duration - speech) / duration) * 1000) / 10,
    word_count: wordCount,
    words_per_minute: Math.round((wordCount / duration) * 60 * 10) / 10,
    initial_non_speech_seconds: 2.4,
    final_non_speech_seconds: 1.6,
  };

  return {
    call_id: `sim-${(seed % 1_000_000).toString(16)}-${seed % 97}`,
    status: "completed",
    language: meta.language && meta.language !== "auto" ? meta.language : "en",
    transcript: scenario.lines.map((l) => l.text).join(" "),
    segments,
    vad: {
      speech_segments: [{ start: 2.4, end: speech }],
      non_speech_segments: [{ start: 0, end: 2.4 }, { start: speech, end: duration }],
      longest_non_speech_seconds: Math.max(1.6, Math.round((duration - speech) * 10) / 10),
      non_speech_count_over_3_seconds: 1,
      non_speech_count_over_5_seconds: 0,
      non_speech_count_over_10_seconds: 0,
    },
    audio_metrics: metrics,
    processing_time_seconds: 14 + (seed % 9),
    database_saved: false,
    __scenario: scenario.intent,
  } as SttResponse;
}

export function simulatedScenarioFor(meta: SimulatedCallMeta): Scenario {
  const seed = hash(`${meta.ref || "call"}|${meta.agentName || "agent"}`);
  return SCENARIOS[seed % SCENARIOS.length];
}

export function simulateAudit(input: {
  ref: string;
  transcript: string;
  segments: TranscriptSegment[];
  parameters: { code: string; name: string; category: string; maxScore: number; criticalViolation: boolean; mandatory: boolean; evaluationType: string }[];
  scenario?: string | null;
}): AiAuditOutput {
  const seed = hash(input.ref);
  const scenario = SCENARIOS[seed % SCENARIOS.length];
  const quoteFrom = (keyword: RegExp, fallbackIdx: number) => {
    const seg = input.segments.find((s) => keyword.test(s.text)) || input.segments[fallbackIdx % Math.max(1, input.segments.length)];
    return seg
      ? { quote: seg.text, start_seconds: seg.start, end_seconds: seg.end, speaker: "unknown" }
      : { quote: input.transcript.slice(0, 80), start_seconds: 0, end_seconds: 2, speaker: "unknown" };
  };

  const results: AiParameterResult[] = input.parameters.map((param, idx) => {
    const paramSeed = hash(`${input.ref}-${param.code}`);
    const roll = paramSeed % 100;
    const isCompliance = /compliance|threat|abus|misleading|verification|hold|silence/i.test(param.name);
    const fail = isCompliance ? roll > 82 : roll > 88;
    const na = /satisfaction/i.test(param.name) && roll % 11 === 0;
    const unable = param.mandatory && roll % 29 === 0;
    const status: AiParameterResult["status"] = unable
      ? "UNABLE_TO_EVALUATE"
      : na
        ? "NOT_APPLICABLE"
        : fail
          ? "FAIL"
          : "PASS";
    const earned = status === "PASS" ? param.maxScore : status === "FAIL" ? Math.round(param.maxScore * (0.2 + (roll % 30) / 100)) : 0;
    const evidence = status === "NOT_APPLICABLE" ? [] : [quoteFrom(/thank|understand|apolog|verify|refund|hold|deliver|instalment|connect/i, idx + 1)];
    const reasonMap: Record<string, string> = {
      PASS: `Agent behaviour satisfies the requirement: ${param.name.toLowerCase()} was demonstrated consistently.`,
      FAIL: `Requirement not met: ${param.name.toLowerCase()} was missing or handled incorrectly in the interaction.`,
      NOT_APPLICABLE: "Scenario did not present an opportunity to evaluate this parameter.",
      UNABLE_TO_EVALUATE: "Transcript/speaker attribution was not reliable enough to evaluate this parameter safely.",
    };
    return {
      parameter_id: param.code,
      parameter_name: param.name,
      status,
      earned_score: earned,
      max_score: param.maxScore,
      reason: reasonMap[status],
      evidence,
      confidence: status === "UNABLE_TO_EVALUATE" ? 0.2 : 0.72 + (paramSeed % 20) / 100,
      needs_review: status === "UNABLE_TO_EVALUATE" || (status === "FAIL" && param.criticalViolation) || (status === "FAIL" && evidence.length === 0),
    };
  });

  const violations: AiViolation[] = results
    .filter((r) => r.status === "FAIL" && input.parameters.find((p) => p.code === r.parameter_id)?.criticalViolation)
    .map((r) => ({
      parameter_id: r.parameter_id,
      type: r.parameter_name.toLowerCase().replace(/\s+/g, "_"),
      severity: "critical",
      description: `${r.parameter_name} failed. ${r.reason}`,
      evidence: r.evidence[0]?.quote || r.reason,
      start_seconds: r.evidence[0]?.start_seconds,
      end_seconds: r.evidence[0]?.end_seconds,
      speaker: "unknown",
      speaker_attribution_confidence: "low",
      needs_review: true,
    }));

  const failedNames = results.filter((r) => r.status === "FAIL").map((r) => r.parameter_name);
  return {
    call_summary: `Customer contacted the team regarding ${scenario.intent.toLowerCase()}. The agent ${
      scenario.outcome === "resolved" ? "resolved the request and confirmed next steps" : "raised a follow-up for review"
    } during the conversation.`,
    customer_intent: scenario.intent,
    call_outcome: scenario.outcome,
    customer_sentiment: scenario.sentiment,
    agent_sentiment: "professional",
    parameter_results: results,
    violations,
    strengths: results.filter((r) => r.status === "PASS").slice(0, 3).map((r) => `${r.parameter_name}: ${r.reason}`),
    improvement_areas: failedNames.length ? failedNames.map((n) => `${n} requires coaching.`) : ["No material quality gap detected in this call."],
    coaching_suggestions: failedNames.length
      ? [`Coach the agent on ${failedNames[0]} and re-audit the next five calls.`, "Reinforce mandatory verification and hold-courtesy steps during huddles."]
      : ["Recognise the agent for consistent adherence to the quality framework."],
    compliance_risks: violations.length ? violations.map((v) => v.description) : [],
    audit_warnings: ["SIMULATION: generated by the local AuditPulse simulator because no Gemini key is configured."],
    needs_human_review: results.some((r) => r.needs_review),
  };
}

export function simulatedConversationForScenario(meta: SimulatedCallMeta) {
  const scenario = simulatedScenarioFor(meta);
  return pick(scenario.lines, hash(meta.ref || "x")).text;
}
