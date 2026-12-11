import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activityLogs, calls, campaigns, clients, processingJobs, uploadBatches } from "@/db/schema";
import { assertClientAccess, AuthError, requireApiMenu } from "@/lib/auth";
import { autoMap, parseSpreadsheet, TARGET_FIELDS, validateRows } from "@/lib/excel";
import { getWorkerSettings } from "@/lib/pipeline";

export async function readUpload(request: Request) {
  const user = await requireApiMenu("upload", ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"]);
  const form = await request.formData().catch(() => {
    throw new AuthError("Send the spreadsheet as a multipart file upload.", 400);
  });
  const clientId = z.uuid().safeParse(form.get("clientId"));
  if (!clientId.success) throw new AuthError("Select a valid client.", 400);
  assertClientAccess(user, clientId.data);

  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new AuthError("Choose a non-empty spreadsheet.", 400);
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw new AuthError("Upload an .xlsx or .csv file.", 415);

  const { headers, rows, rowNumbers } = await parseSpreadsheet(file).catch(() => {
    throw new AuthError("The spreadsheet could not be opened. Check the file and save it as .xlsx or .csv.", 422);
  });
  if (!headers.length || !rows.length) throw new AuthError("Include a header row and at least one call row.", 422);
  if (rows.length > 20000) throw new AuthError("Upload up to 20,000 call rows per file.", 422);

  let mapping = autoMap(headers);
  const submitted = form.get("mapping");
  if (typeof submitted === "string") {
    try {
      const fields = z.record(z.string(), z.string()).parse(JSON.parse(submitted));
      mapping = Object.fromEntries(TARGET_FIELDS.flatMap(({ key }) =>
        headers.includes(fields[key]) ? [[key, fields[key]]] : [],
      ));
    } catch {
      throw new AuthError("Invalid spreadsheet column mapping.", 400);
    }
  }
  return { user, form, clientId: clientId.data, file, headers, rows, rowNumbers, mapping, targets: TARGET_FIELDS };
}

type Upload = Awaited<ReturnType<typeof readUpload>>;

function activeClient(clientId: string) {
  return and(eq(clients.id, clientId), eq(clients.status, "ACTIVE"), isNull(clients.deletedAt));
}

type ValidatedRow = ReturnType<typeof validateRows>["validated"][number];
type UploadTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function findImportedHashes(clientId: string, rows: ValidatedRow[], conn: typeof db | UploadTransaction) {
  const hashes = [...new Set(rows.flatMap((row) => row.valid && row.normalized.recordingUrlHash ? [row.normalized.recordingUrlHash] : []))];
  const existing = new Set<string>();
  for (let offset = 0; offset < hashes.length; offset += 400) {
    const matches = await conn.select({ hash: calls.recordingUrlHash }).from(calls)
      .where(and(eq(calls.clientId, clientId), inArray(calls.recordingUrlHash, hashes.slice(offset, offset + 400))));
    for (const { hash } of matches) if (hash) existing.add(hash);
  }
  return existing;
}

type Duplicate = { rowNumber: number; duplicateOfRow: number } | { rowNumber: number; alreadyImported: true; duplicateOfRow?: never };

function getDuplicates(rows: ValidatedRow[], existing: ReadonlySet<string>) {
  const firstRowByHash = new Map<string, number>();
  const duplicates = new Map<number, Duplicate>();
  for (const row of rows) {
    const hash = row.normalized.recordingUrlHash;
    if (!row.valid || !hash) continue;
    const first = firstRowByHash.get(hash);
    if (existing.has(hash)) duplicates.set(row.rowNumber, { rowNumber: row.rowNumber, alreadyImported: true });
    else if (first !== undefined) duplicates.set(row.rowNumber, { rowNumber: row.rowNumber, duplicateOfRow: first });
    else firstRowByHash.set(hash, row.rowNumber);
  }
  return duplicates;
}

export async function previewUpload(upload: Upload) {
  const validation = validateRows(upload.rows, upload.mapping, upload.rowNumbers);
  return inspectUpload(upload, await findImportedHashes(upload.clientId, validation.validated, db), validation);
}

export function inspectUpload(
  { rows, mapping, rowNumbers }: Upload,
  existing: ReadonlySet<string> = new Set(),
  { validated, summary } = validateRows(rows, mapping, rowNumbers),
) {
  const duplicates = getDuplicates(validated, existing);
  const ready = validated.filter((row) => row.valid && !duplicates.has(row.rowNumber));
  const reviewRow = (row: (typeof validated)[number], index: number) => ({
    rowNumber: row.rowNumber,
    valid: row.valid,
    errors: row.errors,
    recordingUrl: row.recordingUrl,
    data: rows[index],
    duplicate: duplicates.get(row.rowNumber) ?? null,
  });
  return {
    summary: { ...summary, recordingUrls: validated.filter((row) => row.normalized.recordingUrlHash).length, ready: ready.length, duplicates: duplicates.size },
    eligibleCalls: ready.flatMap((row) => row.recordingUrl ? [{
      rowNumber: row.rowNumber,
      recordingUrl: row.recordingUrl,
      externalCallId: row.normalized.externalCallId,
    }] : []),
    preview: validated.slice(0, 25).map(reviewRow),
    invalidRows: validated.flatMap((row, index) =>
      !row.valid ? [reviewRow(row, index)] : [],
    ),
    duplicates: [...duplicates.values()],
  };
}

export async function commitUpload(upload: Upload) {
  const { form, file, clientId, mapping, user } = upload;
  const campaignId = z.uuid().safeParse(form.get("campaignId"));
  if (!campaignId.success) throw new AuthError("Select a valid campaign.", 400);
  const { validated, summary } = validateRows(upload.rows, mapping, upload.rowNumbers);
  const eligible = validated.filter((row) => row.valid);
  if (!eligible.length) throw new AuthError("There are no valid calls to audit.", 422);

  const identifier = form.get("callIdentifier");
  const lookup = typeof identifier === "string" ? identifier.trim() : "";
  const limit = Number(form.get("auditLimit"));
  const rowNumber = Number(form.get("selectedRow"));
  let candidateRows = eligible;
  if (lookup) {
    const match = eligible.find((row) => row.rowNumber === rowNumber && (
      row.recordingUrl === lookup || row.normalized.externalCallId === lookup
    ));
    if (!match) throw new AuthError("Select a matching, valid call from this spreadsheet.", 422);
    candidateRows = [match];
  } else {
    if (!Number.isInteger(limit) || limit < 1 || limit > eligible.length) {
      throw new AuthError("Enter an audit count between 1 and " + eligible.length + ".", 422);
    }
  }
  const requestId = z.uuid().safeParse(form.get("requestId"));
  const key = requestId.success
    ? createHash("sha256").update(JSON.stringify([user.id, requestId.data, campaignId.data, mapping, lookup, lookup ? rowNumber : limit])).digest("hex")
    : null;
  const settings = await getWorkerSettings();

  return db.transaction(async (tx) => {
    const [client] = await tx.select().from(clients).where(activeClient(clientId)).for("share");
    if (!client) throw new AuthError("Client is unavailable.", 404);
    const [campaign] = await tx.select().from(campaigns).where(and(
      eq(campaigns.id, campaignId.data),
      eq(campaigns.clientId, clientId),
      eq(campaigns.status, "ACTIVE"),
    )).for("share");
    if (!campaign) throw new AuthError("Select an active campaign for this client.", 422);

    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('auditpulse-upload'), hashtext(${clientId}))`);
    if (key) {
      const [previous] = await tx.select().from(uploadBatches).where(and(
        eq(uploadBatches.clientId, clientId), eq(uploadBatches.idempotencyKey, key),
      ));
      if (previous) return {
        imported: previous.importedRows,
        duplicateRows: previous.duplicateRows,
        summary: { total: previous.totalRows, valid: previous.totalRows - previous.invalidRows, invalid: previous.invalidRows },
        batchId: previous.id,
        campaignId: previous.campaignId,
        replayed: true,
      };
    }

    const duplicates = getDuplicates(candidateRows, await findImportedHashes(clientId, candidateRows, tx));
    const fresh: ValidatedRow[] = [];
    let duplicateRows = 0;
    for (const row of candidateRows) {
      if (fresh.length >= (lookup ? 1 : limit)) break;
      if (duplicates.has(row.rowNumber)) duplicateRows++;
      else fresh.push(row);
    }
    const imported = fresh.length;
    if (!imported) {
      return { imported: 0, duplicateRows, summary, batchId: null, campaignId: campaign.id, replayed: false };
    }

    const [batch] = await tx.insert(uploadBatches).values({
      clientId,
      campaignId: campaign.id,
      fileName: file.name.slice(0, 255),
      fileSize: file.size,
      idempotencyKey: key,
      totalRows: summary.total,
      invalidRows: summary.invalid,
      importedRows: imported,
      duplicateRows,
      mapping,
      errors: validated.filter((row) => !row.valid).map((row) => ({ rowNumber: row.rowNumber, issues: row.errors })),
      createdBy: user.id,
    }).onConflictDoNothing({ target: [uploadBatches.clientId, uploadBatches.idempotencyKey] })
      .returning({ id: uploadBatches.id });
    if (!batch) throw new Error("Could not create upload batch");

    for (let offset = 0; offset < imported; offset += 500) {
      const chunk = fresh.slice(offset, offset + 500);
      const records = chunk.map((row) => {
        const { campaignName, ...fields } = row.normalized;
        return {
          ...fields,
          ref: `UP-${randomUUID().replaceAll("-", "").slice(0, 29)}`,
          clientId,
          campaignId: campaign.id,
          id: randomUUID(),
          batchId: batch.id,
          recordingUrl: row.recordingUrl!,
          language: fields.language || client.defaultLanguage,
          passingScore: campaign.passingScore ?? client.passingScore,
          metadata: campaignName ? { ...fields.metadata, campaignName } : fields.metadata,
          status: "QUEUED" as const,
        };
      });
      await tx.insert(calls).values(records);
      await tx.insert(processingJobs).values(records.map(({ id }) => ({
        callId: id,
        clientId,
        stage: "transcribe" as const,
        priority: 3,
        maxAttempts: settings.maxRetries,
      })));
    }
    await tx.insert(activityLogs).values({
      userId: user.id,
      clientId,
      actorName: user.name,
      action: "UPLOAD_IMPORTED",
      entityType: "upload_batch",
      entityId: batch.id,
      detail: { fileName: file.name, campaignId: campaign.id, imported, duplicates: duplicateRows, invalid: summary.invalid, total: summary.total },
    });
    return { imported, duplicateRows, summary, batchId: batch.id, campaignId: campaign.id, replayed: false };
  });
}
