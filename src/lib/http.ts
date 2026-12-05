import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { BillingError } from "@/lib/billing";

export function jsonOk(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function handleApiError(error: unknown) {
  if (error instanceof AuthError) return jsonError(error.message, error.status);
  if (error instanceof BillingError) return jsonError(error.message, error.status, { code: error.code, ...error.meta });
  const message = error instanceof Error ? error.message : "Unexpected server error";
  console.error("[api]", message);
  return jsonError(message, 500);
}

export function processingMessage(message: string | null, isSuperAdmin = false): string | null {
  if (!message || isSuperAdmin) return message;
  return /\bgemini|\bgroq|whisper|\bstt(?:\b|_)|generativelanguage|external-stt/i.test(message)
    ? "The call could not be processed. Check the recording or retry from the queue."
    : message;
}

export function parseList(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

export function pct(part: number, total: number): number {
  if (!total) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export function round(value: number | null | undefined, digits = 1): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function bucketDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    if (["localhost", "127.0.0.1", "0.0.0.0", "::1", "169.254.169.254"].includes(host)) return false;
    if (host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^(10|127)\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}
