import { createHash } from "node:crypto";
import { isHttpUrl } from "@/lib/http";

export function normalizeRecordingUrl(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, "");
}

export function recordingUrlHash(url: string): string {
  return createHash("sha256").update(normalizeRecordingUrl(url)).digest("hex");
}

export const TARGET_FIELDS = [
  { key: "recording_url", label: "Recording URL", required: true, description: "Direct public audio URL (mp3/wav)." },
  { key: "external_call_id", label: "External call ID", required: false, description: "Client-side call identifier for duplicate detection." },
  { key: "agent_id", label: "Agent ID", required: false },
  { key: "agent_name", label: "Agent name", required: false },
  { key: "customer_phone", label: "Customer phone", required: false, description: "Stored for reference; PII-redacted before AI auditing." },
  { key: "call_date", label: "Call date", required: false, description: "ISO date, e.g. 2026-02-14" },
  { key: "call_time", label: "Call time", required: false, description: "24h time, e.g. 14:35" },
  { key: "duration", label: "Duration (seconds)", required: false },
  { key: "disposition", label: "Disposition", required: false },
  { key: "language", label: "Language", required: false, description: "Language code such as en, hi. Leave blank for auto-detect." },
  { key: "campaign", label: "Campaign", required: false },
  { key: "supervisor", label: "Supervisor", required: false },
  { key: "team", label: "Team", required: false },
  { key: "additional_metadata", label: "Additional metadata", required: false },
] as const;

export type TargetField = (typeof TARGET_FIELDS)[number]["key"];

const SYNONYMS: Record<TargetField, string[]> = {
  recording_url: ["recordingurl", "recordinglink", "audiourl", "callrecording", "recording", "url", "audio", "fileurl", "mediaurl", "link"],
  external_call_id: ["externalcallid", "callid", "callreference", "recordingid", "uniqueid", "interactionid", "ucid", "id"],
  agent_id: ["agentid", "employeeid", "userid", "agentcode", "advisorid"],
  agent_name: ["agentname", "agent", "advisor", "executive", "employee", "username"],
  customer_phone: ["customerphone", "phone", "phonenumber", "mobilenumber", "contactnumber", "customercontact"],
  call_date: ["calldate", "date", "callday", "interactiondate"],
  call_time: ["calltime", "time", "starttime", "callstart", "timestamp"],
  duration: ["duration", "callduration", "durationseconds", "length", "talktime"],
  disposition: ["disposition", "callstatus", "outcome", "status", "result"],
  language: ["language", "lang", "locale"],
  campaign: ["campaign", "campaignname", "process", "businessprocess", "queue"],
  supervisor: ["supervisor", "teamlead", "tl", "manager"],
  team: ["team", "teamname", "group", "lob"],
  additional_metadata: ["additionalmetadata", "metadata", "notes", "comments", "remarks"],
};

const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function autoMap(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  for (const field of TARGET_FIELDS) {
    const candidates = SYNONYMS[field.key];
    const found = headers.find((h) => {
      const n = normalizeHeader(h);
      if (used.has(h)) return false;
      if (n === normalizeHeader(field.key)) return true;
      return candidates.some((c) => n === c || n.includes(c));
    });
    if (found) {
      mapping[field.key] = found;
      used.add(found);
    }
  }
  return mapping;
}

export type ParsedRow = Record<string, string>;

export function parseCsv(text: string): { headers: string[]; rows: ParsedRow[] } {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (!nonEmpty.length) return { headers: [], rows: [] };
  const headers = nonEmpty[0].map((h, i) => h.trim() || `Column ${i + 1}`);
  return {
    headers,
    rows: nonEmpty.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()]))),
  };
}

export async function parseSpreadsheet(file: File): Promise<{ headers: string[]; rows: ParsedRow[] }> {
  const name = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());
  if (name.endsWith(".csv")) return parseCsv(buffer.toString("utf8"));
  if (name.endsWith(".xls")) throw new Error("Legacy .xls is not supported. Please save the file as .xlsx or .csv.");
  if (!name.endsWith(".xlsx")) throw new Error("Unsupported file type. Upload .xlsx or .csv.");

  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { headers: [], rows: [] };
  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber - 1] = String(cell.value ?? "").trim() || `Column ${colNumber}`;
  });
  const rows: ParsedRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: ParsedRow = {};
    let hasValue = false;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const header = headers[colNumber - 1];
      if (!header) return;
      const raw = cell.value;
      const value =
        raw === null || raw === undefined
          ? ""
          : typeof raw === "object" && "hyperlink" in raw
            ? raw.hyperlink
            : typeof raw === "object" && "text" in raw
              ? String(raw.text ?? "")
              : raw instanceof Date
                ? raw.toISOString()
                : cell.text;
      if (value.trim()) hasValue = true;
      values[header] = value.trim();
    });
    if (hasValue) rows.push(values);
  });
  return { headers: headers.filter(Boolean), rows };
}

export type RowValidation = {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  duplicates: string[];
  recordingUrl?: string;
  recordingUrlHash: string | null;
  externalCallId?: string;
  normalized: {
    externalCallId: string | null;
    recordingUrlHash: string | null;
    agentId: string | null;
    agentName: string | null;
    customerPhone: string | null;
    callDate: Date | null;
    durationSeconds: number | null;
    disposition: string | null;
    language: string | null;
    campaignName: string | null;
    supervisor: string | null;
    team: string | null;
    metadata: Record<string, string>;
  };
};

function parseDate(dateStr?: string, timeStr?: string): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const iso = /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed : null;
  if (iso) {
    const withTime = timeStr && !trimmed.includes("T") ? `${trimmed}T${timeStr.trim()}` : trimmed;
    const d = new Date(withTime.length <= 10 ? `${withTime}T00:00:00Z` : withTime);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function validateRows(
  rows: ParsedRow[],
  mapping: Record<string, string>,
  existing: { externalIds: Set<string>; recordingUrlHashes: Set<string> },
): { validated: RowValidation[]; summary: { total: number; valid: number; invalid: number; duplicates: number } } {
  const seenExternal = new Set<string>();
  const seenUris = new Set<string>();
  const validated = rows.map((row, idx) => {
    const errors: string[] = [];
    const duplicates: string[] = [];
    const get = (field: TargetField) => (mapping[field] ? (row[mapping[field]] || "").trim() : "") || "";

    const recordingUrl = get("recording_url");
    if (!recordingUrl) errors.push("Missing required field: Recording URL");
    else if (!isHttpUrl(recordingUrl)) errors.push("Recording URL must be a valid public http(s) URL");

    const externalCallId = get("external_call_id") || null;
    if (externalCallId) {
      if (existing.externalIds.has(externalCallId)) duplicates.push(`External call ID ${externalCallId} already exists for this client`);
      if (seenExternal.has(externalCallId)) duplicates.push(`External call ID ${externalCallId} appears more than once in this file`);
      seenExternal.add(externalCallId);
    }
    const recordingUrlHashValue = recordingUrl ? recordingUrlHash(recordingUrl) : null;
    if (recordingUrlHashValue) {
      if (existing.recordingUrlHashes.has(recordingUrlHashValue)) duplicates.push("This recording URL has already been imported");
      if (seenUris.has(recordingUrlHashValue)) duplicates.push("Duplicate recording URL within this file");
      seenUris.add(recordingUrlHashValue);
    }

    const durationRaw = get("duration");
    let duration: number | null = null;
    if (durationRaw) {
      const numeric = Number(durationRaw.replace(/[^\d.]/g, ""));
      if (!Number.isFinite(numeric) || numeric <= 0) errors.push("Duration must be a positive number of seconds");
      else duration = Math.round(numeric);
    }

    const callDate = parseDate(get("call_date"), get("call_time"));
    if (get("call_date") && !callDate) errors.push("Call date could not be parsed");
    if (callDate && callDate.getTime() > Date.now() + 86400000) errors.push("Call date is in the future");

    const language = get("language").toLowerCase();
    if (language && (language === "string" || language.length > 8)) errors.push("Invalid language code");

    return {
      rowNumber: idx + 2,
      valid: errors.length === 0,
      errors,
      duplicates,
        recordingUrl,
        recordingUrlHash: recordingUrlHashValue,
        externalCallId: externalCallId || undefined,
        normalized: {
          externalCallId,
          recordingUrlHash: recordingUrlHashValue,
        agentId: get("agent_id") || null,
        agentName: get("agent_name") || null,
        customerPhone: get("customer_phone") || null,
        callDate,
        durationSeconds: duration,
        disposition: get("disposition") || null,
        language: language || null,
        campaignName: get("campaign") || null,
        supervisor: get("supervisor") || null,
        team: get("team") || null,
        metadata: (get("additional_metadata") ? { note: get("additional_metadata") } : {}) as Record<string, string>,
      },
    };
  });

  const valid = validated.filter((r) => r.valid && r.duplicates.length === 0).length;
  const duplicates = validated.filter((r) => r.duplicates.length > 0).length;
  return { validated, summary: { total: rows.length, valid, invalid: validated.length - valid - duplicates, duplicates } };
}
