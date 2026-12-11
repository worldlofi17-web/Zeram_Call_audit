import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  boolean,
  decimal,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Shared value types                                                  */
/* ------------------------------------------------------------------ */

export type Role = "SUPER_ADMIN" | "CLIENT_ADMIN" | "QUALITY_ANALYST" | "VIEWER";
export type MenuKey =
  | "dashboard"
  | "coaching"
  | "wallet"
  | "upload"
  | "calls"
  | "queue"
  | "reports"
  | "clients"
  | "settings"
  | "users"
  | "alerts"
  | "campaigns"
  | "prompts"
  | "parameters"
  | "integrations"
  | "activity"
  | "audits"
  | "transcriptions";
export type CallStatus =
  | "UPLOADED"
  | "VALIDATING"
  | "QUEUED"
  | "TRANSCRIBING"
  | "TRANSCRIPTION_COMPLETED"
  | "TRANSCRIPTION_REVIEW_REQUIRED"
  | "AUDIT_QUEUED"
  | "AUDITING"
  | "AUDIT_REVIEW_REQUIRED"
  | "NOT_AUDITABLE"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";
export type JobStage = "fetch" | "transcribe" | "audit" | "notify" | "webhook";
export type JobStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
export type ParameterEvaluationType = "PASS_FAIL" | "NUMERIC" | "YES_NO" | "SEVERITY" | "TEXT_FEEDBACK";
export type FindingStatus = "PASS" | "FAIL" | "PARTIAL" | "NOT_APPLICABLE" | "UNABLE_TO_EVALUATE";

export interface PromptTemplateCompiled {
  system: string;
  user: string;
  variables: string[];
}

export const DEFAULT_PARAMETER_SEEDS = [
  "Opening Greeting",
  "Agent Identification",
  "Customer Verification",
  "Issue Understanding",
  "Product Knowledge",
  "Resolution Quality",
  "Hold & Dead Air Management",
  "Call Control",
  "Communication Clarity",
  "Empathy & Tone",
  "Abusive Language Detection",
  "Threat Detection",
  "Compliance Adherence",
  "Misleading Information",
  "Call Closing",
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const id = () => varchar("id", { length: 36 }).primaryKey().$defaultFn(() => randomUUID());
const uid = (name: string) => varchar(name, { length: 36 });
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

/* ------------------------------------------------------------------ */
/* Tenancy, identity and access                                        */
/* ------------------------------------------------------------------ */

export const clients = pgTable(
  "clients",
  {
    id: id(),
    code: varchar("code", { length: 30 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    logoUrl: text("logo_url"),
    industry: varchar("industry", { length: 255 }),
    contactName: varchar("contact_name", { length: 255 }),
    contactEmail: varchar("contact_email", { length: 255 }),
    contactPhone: varchar("contact_phone", { length: 50 }),
    address: varchar("address", { length: 500 }),
    timezone: varchar("timezone", { length: 64 }).default("Asia/Kolkata").notNull(),
    status: varchar("status", { length: 20 }).$type<"ACTIVE" | "INACTIVE" | "SUSPENDED">().default("ACTIVE").notNull(),
    defaultLanguage: varchar("default_language", { length: 16 }).default("auto").notNull(),
    passingScore: integer("passing_score").default(80).notNull(),
    minAudioDurationSeconds: integer("min_audio_duration_seconds").default(15).notNull(),
    minSpeechDurationSeconds: integer("min_speech_duration_seconds").default(10).notNull(),
    minTranscriptWords: integer("min_transcript_words").default(15).notNull(),
    minAuditCoveragePercent: integer("min_audit_coverage_percent").default(70).notNull(),
    skipGeminiForIneligible: boolean("skip_gemini_for_ineligible").default(true).notNull(),
    saveTranscriptionForSkipped: boolean("save_transcription_for_skipped").default(true).notNull(),
    balanceAmount: decimal("balance_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    currency: varchar("currency", { length: 10 }).default("INR").notNull(),
    costPerSuccessfulAudit: decimal("cost_per_successful_audit", { precision: 12, scale: 2 }).default("0.00").notNull(),
    scoreBands: jsonb("score_bands").$type<{ excellent: number; good: number; improvement: number }>(),
    criticalAlertRecipients: jsonb("critical_alert_recipients").$type<string[]>().default([]).notNull(),
    ccRecipients: jsonb("cc_recipients").$type<string[]>().default([]).notNull(),
    dailyReportRecipients: jsonb("daily_report_recipients").$type<string[]>().default([]).notNull(),
    weeklyReportRecipients: jsonb("weekly_report_recipients").$type<string[]>().default([]).notNull(),
    notes: text("notes"),
    settings: jsonb("settings").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("clients_code_uq").on(t.code), index("clients_status_idx").on(t.status)],
);

export const users = pgTable(
  "users",
  {
    id: id(),
    email: varchar("email", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 50 }),
    designation: varchar("designation", { length: 150 }),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    role: varchar("role", { length: 30 }).$type<Role>().default("VIEWER").notNull(),
    clientId: uid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 20 }).$type<"ACTIVE" | "SUSPENDED">().default("ACTIVE").notNull(),
    menuAccess: jsonb("menu_access").$type<MenuKey[] | null>().default(null),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email), index("users_client_idx").on(t.clientId)],
);

export const agents = pgTable(
  "agents",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    externalId: varchar("external_id", { length: 150 }),
    name: varchar("name", { length: 255 }).notNull(),
    team: varchar("team", { length: 100 }),
    supervisor: varchar("supervisor", { length: 150 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("agents_client_external_uq").on(t.clientId, t.externalId)],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 150 }).notNull(),
    description: text("description"),
    language: varchar("language", { length: 16 }).default("auto").notNull(),
    passingScore: integer("passing_score"),
    minAudioDurationSeconds: integer("min_audio_duration_seconds"),
    minSpeechDurationSeconds: integer("min_speech_duration_seconds"),
    minTranscriptWords: integer("min_transcript_words"),
    minAuditCoveragePercent: integer("min_audit_coverage_percent"),
    skipGeminiForIneligible: boolean("skip_gemini_for_ineligible"),
    saveTranscriptionForSkipped: boolean("save_transcription_for_skipped"),
    promptId: uid("prompt_id"),
    criticalViolationRules: jsonb("critical_violation_rules")
      .$type<{ autoFail: boolean; scoreCap: number | null; manualReview: boolean }>()
      .default({ autoFail: true, scoreCap: null, manualReview: true })
      .notNull(),
    status: varchar("status", { length: 20 }).$type<"ACTIVE" | "PAUSED" | "ARCHIVED">().default("ACTIVE").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("campaigns_client_name_uq").on(t.clientId, t.name)],
);

export const clientApiKeys = pgTable(
  "client_api_keys",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 150 }).notNull(),
    keyHash: varchar("key_hash", { length: 128 }).notNull(),
    keyPrefix: varchar("key_prefix", { length: 40 }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("api_keys_client_idx").on(t.clientId), uniqueIndex("api_keys_prefix_uq").on(t.keyPrefix)],
);
/* ------------------------------------------------------------------ */
/* Audit configuration + prompt studio                                 */
/* ------------------------------------------------------------------ */

export const auditParameters = pgTable(
  "audit_parameters",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 40 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    category: varchar("category", { length: 80 }).default("General").notNull(),
    description: text("description"),
    instructions: text("instructions"),
    positiveExamples: text("positive_examples"),
    negativeExamples: text("negative_examples"),
    maxScore: integer("max_score").default(10).notNull(),
    weight: doublePrecision("weight").default(1).notNull(),
    evaluationType: varchar("evaluation_type", { length: 30 })
      .$type<ParameterEvaluationType>()
      .default("PASS_FAIL")
      .notNull(),
    criticalViolation: boolean("critical_violation").default(false).notNull(),
    mandatory: boolean("mandatory").default(false).notNull(),
    alertSeverity: varchar("alert_severity", { length: 20 })
      .$type<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW">()
      .default("MEDIUM")
      .notNull(),
    alertEnabled: boolean("alert_enabled").default(false).notNull(),
    displayOrder: integer("display_order").default(0).notNull(),
    active: boolean("active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("audit_params_client_idx").on(t.clientId), uniqueIndex("audit_params_client_code_uq").on(t.clientId, t.code)],
);

export const promptTemplates = pgTable(
  "prompt_templates",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    campaignId: uid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    name: varchar("name", { length: 255 }).notNull(),
    systemInstructions: text("system_instructions").notNull(),
    businessContext: text("business_context"),
    auditInstructions: text("audit_instructions"),
    complianceRequirements: text("compliance_requirements"),
    outputLanguage: varchar("output_language", { length: 40 }).default("English").notNull(),
    version: integer("version").default(1).notNull(),
    status: varchar("status", { length: 20 }).$type<"DRAFT" | "ACTIVE" | "ARCHIVED">().default("DRAFT").notNull(),
    active: boolean("active").default(false).notNull(),
    createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("prompt_templates_client_idx").on(t.clientId)],
);

export const promptVersions = pgTable(
  "prompt_versions",
  {
    id: id(),
    promptId: uid("prompt_id").notNull().references(() => promptTemplates.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    note: text("note"),
    createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("prompt_versions_prompt_idx").on(t.promptId), uniqueIndex("prompt_versions_prompt_version_uq").on(t.promptId, t.version)],
);

/* ------------------------------------------------------------------ */
/* Uploads, calls and processing                                       */
/* ------------------------------------------------------------------ */

export const uploadBatches = pgTable(
  "upload_batches",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    campaignId: uid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    fileSize: integer("file_size").default(0).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 64 }),
    totalRows: integer("total_rows").default(0).notNull(),
    importedRows: integer("imported_rows").default(0).notNull(),
    duplicateRows: integer("duplicate_rows").default(0).notNull(),
    invalidRows: integer("invalid_rows").default(0).notNull(),
    mapping: jsonb("mapping").$type<Record<string, string>>().default({}).notNull(),
    errors: jsonb("errors").$type<{ rowNumber: number; issues: string[] }[]>().default([]).notNull(),
    status: varchar("status", { length: 20 }).$type<"IMPORTED" | "COMPLETED" | "PARTIAL" | "FAILED">().default("IMPORTED").notNull(),
    createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("upload_batches_client_idx").on(t.clientId), uniqueIndex("upload_batches_idem_uq").on(t.clientId, t.idempotencyKey)],
);

export const calls = pgTable(
  "calls",
  {
    id: id(),
    ref: varchar("ref", { length: 32 }).notNull(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    campaignId: uid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    batchId: uid("batch_id").references(() => uploadBatches.id, { onDelete: "set null" }),
    externalCallId: varchar("external_call_id", { length: 150 }),
    agentId: varchar("agent_id", { length: 60 }),
    agentName: varchar("agent_name", { length: 255 }),
    supervisor: varchar("supervisor", { length: 150 }),
    team: varchar("team", { length: 100 }),
    customerPhone: varchar("customer_phone", { length: 40 }),
    callDate: timestamp("call_date", { withTimezone: true }),
    durationSeconds: integer("duration_seconds"),
    disposition: varchar("disposition", { length: 64 }),
    language: varchar("language", { length: 16 }).default("auto").notNull(),
    recordingUrl: text("recording_url").notNull(),
    recordingUrlHash: varchar("recording_url_hash", { length: 64 }),
    status: varchar("status", { length: 40 }).$type<CallStatus>().default("UPLOADED").notNull(),
    sttCallId: varchar("stt_call_id", { length: 80 }),
    latestAuditId: uid("latest_audit_id"),
    score: doublePrecision("score"),
    band: varchar("band", { length: 30 }),
    passingScore: integer("passing_score"),
    criticalViolations: integer("critical_violations").default(0).notNull(),
    needsReview: boolean("needs_review").default(false).notNull(),
    retryCount: integer("retry_count").default(0).notNull(),
    processingMs: integer("processing_ms"),
    costAmount: decimal("cost_amount", { precision: 12, scale: 2 }),
    failureReason: text("failure_reason"),
    auditReason: varchar("audit_reason", { length: 80 }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    source: varchar("source", { length: 10 }).$type<"UPLOAD" | "API">().default("UPLOAD").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("calls_api_client_external_uq").on(t.clientId, t.externalCallId).where(sql`${t.source} = 'API'`),
    uniqueIndex("calls_api_client_url_uq").on(t.clientId, t.recordingUrlHash).where(sql`${t.source} = 'API'`),
    uniqueIndex("calls_ref_uq").on(t.ref),
    index("calls_client_date_idx").on(t.clientId, t.callDate),
    index("calls_status_idx").on(t.status),
    index("calls_campaign_idx").on(t.campaignId),
    index("calls_agent_idx").on(t.clientId, t.agentId),
  ],
);
export const transcriptions = pgTable(
  "transcriptions",
  {
    id: id(),
    callId: uid("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    sttCallId: varchar("stt_call_id", { length: 80 }),
    language: varchar("language", { length: 16 }),
    transcript: text("transcript").notNull(),
    segments: jsonb("segments").$type<unknown[]>().default([]).notNull(),
    vad: jsonb("vad").$type<Record<string, unknown>>(),
    audioMetrics: jsonb("audio_metrics").$type<Record<string, unknown>>(),
    rawResponse: jsonb("raw_response").$type<Record<string, unknown>>(),
    wordCount: integer("word_count").default(0).notNull(),
    wordsPerMinute: doublePrecision("words_per_minute"),
    durationSeconds: doublePrecision("duration_seconds"),
    speechPercentage: doublePrecision("speech_percentage"),
    qualityStatus: varchar("quality_status", { length: 20 }).$type<"RELIABLE" | "REVIEW_REQUIRED">().default("RELIABLE").notNull(),
    qualityFlags: jsonb("quality_flags").$type<{ code: string; message: string; severity: string }[]>().default([]).notNull(),
    provider: varchar("provider", { length: 80 }).default("external-stt").notNull(),
    model: varchar("model", { length: 80 }),
    isSimulated: boolean("is_simulated").default(false).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("transcriptions_call_uq").on(t.callId)],
);

export const audits = pgTable(
  "audits",
  {
    id: id(),
    callId: uid("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    promptId: uid("prompt_id").references(() => promptTemplates.id, { onDelete: "set null" }),
    promptVersion: integer("prompt_version"),
    model: varchar("model", { length: 80 }),
    isSimulated: boolean("is_simulated").default(false).notNull(),
    rawOutput: jsonb("raw_output").$type<Record<string, unknown>>(),
    summary: text("summary"),
    customerIntent: text("customer_intent"),
    callOutcome: text("call_outcome"),
    customerSentiment: varchar("customer_sentiment", { length: 50 }),
    agentSentiment: varchar("agent_sentiment", { length: 50 }),
    score: doublePrecision("score"),
    coverage: doublePrecision("coverage"),
    band: varchar("band", { length: 30 }),
    passingScore: integer("passing_score"),
    status: varchar("status", { length: 30 }).$type<"COMPLETED" | "REVIEW_REQUIRED" | "OVERRIDDEN" | "NOT_AUDITABLE">().default("COMPLETED").notNull(),
    needsHumanReview: boolean("needs_human_review").default(false).notNull(),
    configSnapshot: jsonb("config_snapshot").$type<Record<string, unknown>>(),
    tokenUsage: jsonb("token_usage").$type<Record<string, number>>(),
    strengths: jsonb("strengths").$type<string[]>().default([]).notNull(),
    improvements: jsonb("improvements").$type<string[]>().default([]).notNull(),
    coaching: jsonb("coaching").$type<string[]>().default([]).notNull(),
    complianceRisks: jsonb("compliance_risks").$type<string[]>().default([]).notNull(),
    warnings: jsonb("warnings").$type<string[]>().default([]).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("audits_call_idx").on(t.callId), index("audits_client_idx").on(t.clientId)],
);

export const manualAuditReviews = pgTable(
  "manual_audit_reviews",
  {
    id: id(),
    callId: uid("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    auditId: uid("audit_id").references(() => audits.id, { onDelete: "set null" }),
    reviewerId: uid("reviewer_id").references(() => users.id, { onDelete: "set null" }),
    reviewerName: varchar("reviewer_name", { length: 255 }),
    decision: varchar("decision", { length: 20 }).notNull(),
    finalScore: doublePrecision("final_score"),
    band: varchar("band", { length: 30 }),
    reason: text("reason").notNull(),
    overrides: jsonb("overrides").$type<unknown[]>().default([]).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("manual_audit_reviews_call_idx").on(t.callId)],
);

export const auditParameterResults = pgTable(
  "audit_parameter_results",
  {
    id: id(),
    auditId: uid("audit_id").notNull().references(() => audits.id, { onDelete: "cascade" }),
    callId: uid("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    parameterId: uid("parameter_id").references(() => auditParameters.id, { onDelete: "set null" }),
    parameterCode: varchar("parameter_code", { length: 40 }).notNull(),
    parameterName: varchar("parameter_name", { length: 255 }).notNull(),
    category: varchar("category", { length: 80 }).default("General").notNull(),
    status: varchar("status", { length: 30 }).$type<FindingStatus>().notNull(),
    earnedScore: doublePrecision("earned_score").default(0).notNull(),
    maxScore: doublePrecision("max_score").default(0).notNull(),
    weight: doublePrecision("weight").default(1).notNull(),
    weightedEarned: doublePrecision("weighted_earned").default(0).notNull(),
    reason: text("reason"),
    evidence: jsonb("evidence").$type<unknown[]>().default([]).notNull(),
    confidence: doublePrecision("confidence"),
    needsReview: boolean("needs_review").default(false).notNull(),
    isCritical: boolean("is_critical").default(false).notNull(),
    source: varchar("source", { length: 20 }).$type<"AI" | "MANUAL">().default("AI").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_results_audit_idx").on(t.auditId), index("audit_results_call_idx").on(t.callId)],
);

export type CoachingStatus = "OPEN" | "IN_PROGRESS" | "FOLLOW_UP_DUE" | "COMPLETED";
export type CoachingCriterion = {
  code: string;
  name: string;
  status: FindingStatus;
  earned: number;
  max: number;
  evidence: { quote: string; start_seconds?: number; end_seconds?: number }[];
};

export const coachingRules = pgTable("coaching_rules", {
  clientId: uid("client_id").primaryKey().references(() => clients.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").default(false).notNull(),
  cutoff: doublePrecision("cutoff").default(75).notNull(),
});

export const coachingTasks = pgTable("coaching_tasks", {
  id: id(),
  clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  callId: uid("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
  auditId: uid("audit_id").references(() => audits.id, { onDelete: "set null" }),
  agentId: uid("agent_id").notNull().references(() => agents.id, { onDelete: "restrict" }),
  score: doublePrecision("score").notNull(),
  cutoff: doublePrecision("cutoff").notNull(),
  criteria: jsonb("criteria").$type<CoachingCriterion[]>().default([]).notNull(),
  plan: text("plan").notNull(),
  ownerId: uid("owner_id").references(() => users.id, { onDelete: "set null" }),
  dueDate: varchar("due_date", { length: 10 }),
  status: varchar("status", { length: 20 }).$type<CoachingStatus>().default("OPEN").notNull(),
  followUpAuditId: uid("follow_up_audit_id").references(() => audits.id, { onDelete: "set null" }),
  completionReason: text("completion_reason"),
  reviewedSource: jsonb("reviewed_source").$type<{ auditId: string; score: number | null }>(),
  followUpEvidence: jsonb("follow_up_evidence").$type<{ callId: string; ref: string; score: number; criteria: CoachingCriterion[] }>(),
  reviewRequired: boolean("review_required").default(false).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("coaching_tasks_call_uq").on(t.callId), index("coaching_tasks_client_status_idx").on(t.clientId, t.status)]);

export const violations = pgTable(
  "violations",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    callId: uid("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    auditId: uid("audit_id").references(() => audits.id, { onDelete: "set null" }),
    parameterId: uid("parameter_id").references(() => auditParameters.id, { onDelete: "set null" }),
    parameterName: varchar("parameter_name", { length: 255 }),
    type: varchar("type", { length: 80 }).notNull(),
    severity: varchar("severity", { length: 20 }).$type<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW">().default("MEDIUM").notNull(),
    description: text("description"),
    evidence: text("evidence"),
    startSeconds: doublePrecision("start_seconds"),
    endSeconds: doublePrecision("end_seconds"),
    speaker: varchar("speaker", { length: 60 }),
    attributionConfidence: doublePrecision("attribution_confidence"),
    needsReview: boolean("needs_review").default(false).notNull(),
    verified: boolean("verified").default(false).notNull(),
    source: varchar("source", { length: 20 }).$type<"AI" | "MANUAL">().default("AI").notNull(),
    status: varchar("status", { length: 20 }).$type<"OPEN" | "ACKNOWLEDGED" | "RESOLVED">().default("OPEN").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("violations_client_idx").on(t.clientId), index("violations_call_idx").on(t.callId)],
);
export const callCostLedger = pgTable(
  "call_cost_ledger",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    callId: uid("call_id").references(() => calls.id, { onDelete: "cascade" }),
    auditId: uid("audit_id").references(() => audits.id, { onDelete: "set null" }),
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
    currency: varchar("currency", { length: 10 }).default("INR").notNull(),
    entryType: varchar("entry_type", { length: 20 }).$type<"DEBIT" | "CREDIT" | "ADJUSTMENT">().notNull(),
    reason: varchar("reason", { length: 255 }).notNull(),
    balanceAfter: decimal("balance_after", { precision: 12, scale: 2 }).notNull(),
    createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("call_cost_ledger_call_uq").on(t.callId), index("call_cost_ledger_client_idx").on(t.clientId, t.createdAt)],
);

export const alerts = pgTable(
  "alerts",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    callId: uid("call_id").references(() => calls.id, { onDelete: "set null" }),
    ruleId: uid("rule_id"),
    type: varchar("type", { length: 50 }).notNull(),
    severity: varchar("severity", { length: 20 }).$type<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW">().default("HIGH").notNull(),
    subject: varchar("subject", { length: 500 }).notNull(),
    message: text("message").notNull(),
    status: varchar("status", { length: 20 }).$type<"OPEN" | "ACKNOWLEDGED" | "RESOLVED" | "PENDING_APPROVAL">().default("OPEN").notNull(),
    dedupeKey: varchar("dedupe_key", { length: 255 }).notNull(),
    requiresApproval: boolean("requires_approval").default(false).notNull(),
    acknowledgedBy: uid("acknowledged_by").references(() => users.id, { onDelete: "set null" }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("alerts_client_idx").on(t.clientId),
    index("alerts_status_idx").on(t.status),
    uniqueIndex("alerts_dedupe_uq").on(t.dedupeKey),
  ],
);

export const alertRules = pgTable(
  "alert_rules",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    campaignId: uid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    name: varchar("name", { length: 255 }).notNull(),
    triggerType: varchar("trigger_type", { length: 40 }).notNull(),
    parameterId: uid("parameter_id").references(() => auditParameters.id, { onDelete: "set null" }),
    operator: varchar("operator", { length: 10 }).$type<"LT" | "LTE" | "GT" | "GTE" | "EQ" | "CONTAINS">().default("LT").notNull(),
    threshold: doublePrecision("threshold"),
    severity: varchar("severity", { length: 20 }).$type<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW">().default("HIGH").notNull(),
    recipients: jsonb("recipients").$type<string[]>().default([]).notNull(),
    cc: jsonb("cc").$type<string[]>().default([]).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    mode: varchar("mode", { length: 20 }).$type<"IMMEDIATE" | "DIGEST">().default("IMMEDIATE").notNull(),
    cooldownMinutes: integer("cooldown_minutes").default(30).notNull(),
    requiresApproval: boolean("requires_approval").default(false).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("alert_rules_client_idx").on(t.clientId)],
);

export const notificationJobs = pgTable(
  "notification_jobs",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    alertId: uid("alert_id").references(() => alerts.id, { onDelete: "set null" }),
    kind: varchar("kind", { length: 20 }).$type<"ALERT" | "REPORT" | "TEST">().default("ALERT").notNull(),
    recipient: varchar("recipient", { length: 255 }).notNull(),
    cc: jsonb("cc").$type<string[]>().default([]).notNull(),
    subject: varchar("subject", { length: 500 }).notNull(),
    body: text("body").notNull(),
    status: varchar("status", { length: 20 }).$type<"PENDING" | "SENT" | "FAILED" | "CANCELLED">().default("PENDING").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    lastError: text("last_error"),
    provider: varchar("provider", { length: 100 }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("notification_jobs_client_idx").on(t.clientId),
    index("notification_jobs_status_idx").on(t.status),
    uniqueIndex("notif_alert_recipient_uq").on(t.alertId, t.recipient, t.kind),
  ],
);

export const notificationLogs = pgTable(
  "notification_logs",
  {
    id: id(),
    notificationId: uid("notification_id").notNull().references(() => notificationJobs.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 100 }),
    status: varchar("status", { length: 20 }).notNull(),
    response: text("response"),
    createdAt: createdAt(),
  },
  (t) => [index("notification_logs_notification_idx").on(t.notificationId)],
);

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: id(),
    clientId: uid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    secret: varchar("secret", { length: 255 }).notNull(),
    events: jsonb("events").$type<string[]>().default([]).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("webhook_endpoints_client_idx").on(t.clientId)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: id(),
    endpointId: uid("endpoint_id").notNull().references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    callId: uid("call_id").references(() => calls.id, { onDelete: "set null" }),
    event: varchar("event", { length: 50 }).notNull(),
    status: varchar("status", { length: 20 }).$type<"PENDING" | "SENT" | "FAILED">().default("PENDING").notNull(),
    responseCode: integer("response_code"),
    attempts: integer("attempts").default(0).notNull(),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [index("webhook_deliveries_endpoint_idx").on(t.endpointId)],
);
export const processingJobs = pgTable(
  "processing_jobs",
  {
    id: id(),
    callId: uid("call_id").references(() => calls.id, { onDelete: "cascade" }),
    clientId: uid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    stage: varchar("stage", { length: 30 }).$type<JobStage>().notNull(),
    status: varchar("status", { length: 20 }).$type<JobStatus>().default("pending").notNull(),
    priority: integer("priority").default(5).notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(3).notNull(),
    availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    lockedBy: varchar("locked_by", { length: 120 }),
    lastError: text("last_error"),
    durationMs: integer("duration_ms"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("jobs_status_idx").on(t.status, t.availableAt), index("jobs_call_idx").on(t.callId), index("jobs_client_idx").on(t.clientId)],
);

export const jobAttempts = pgTable(
  "job_attempts",
  {
    id: id(),
    jobId: uid("job_id").notNull().references(() => processingJobs.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull(),
    stage: varchar("stage", { length: 30 }).notNull(),
    worker: varchar("worker", { length: 120 }),
    status: varchar("status", { length: 20 }).$type<"SUCCEEDED" | "FAILED">().notNull(),
    error: text("error"),
    durationMs: integer("duration_ms"),
    createdAt: createdAt(),
  },
  (t) => [index("job_attempts_job_idx").on(t.jobId)],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: id(),
    userId: uid("user_id").references(() => users.id, { onDelete: "set null" }),
    clientId: uid("client_id").references(() => clients.id, { onDelete: "set null" }),
    actorName: varchar("actor_name", { length: 255 }),
    action: varchar("action", { length: 120 }).notNull(),
    entityType: varchar("entity_type", { length: 80 }),
    entityId: varchar("entity_id", { length: 80 }),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    ip: varchar("ip", { length: 80 }),
    createdAt: createdAt(),
  },
  (t) => [index("activity_logs_client_idx").on(t.clientId), index("activity_logs_action_idx").on(t.action)],
);

export const generatedReports = pgTable(
  "generated_reports",
  {
    id: id(),
    clientId: uid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
    type: varchar("type", { length: 50 }).notNull(),
    format: varchar("format", { length: 10 }).$type<"PDF" | "CSV" | "XLSX">().notNull(),
    status: varchar("status", { length: 20 }).$type<"READY" | "FAILED">().default("READY").notNull(),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    rows: integer("rows").default(0).notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("generated_reports_client_idx").on(t.clientId)],
);

export const emailTemplates = pgTable(
  "email_templates",
  {
    id: id(),
    clientId: uid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 100 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    subject: varchar("subject", { length: 500 }).notNull(),
    body: text("body").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("email_templates_key_uq").on(t.clientId, t.key)],
);

export const systemSettings = pgTable("system_settings", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

export type User = typeof users.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Call = typeof calls.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type Audit = typeof audits.$inferSelect;
export type AuditParameter = typeof auditParameters.$inferSelect;
export type PromptTemplate = typeof promptTemplates.$inferSelect;
export type AlertRule = typeof alertRules.$inferSelect;
export type ProcessingJob = typeof processingJobs.$inferSelect;
export type CallCostLedger = typeof callCostLedger.$inferSelect;
export type ManualAuditReview = typeof manualAuditReviews.$inferSelect;
