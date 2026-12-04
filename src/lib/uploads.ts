import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { calls, campaigns, clients, processingJobs, uploadBatches } from "@/db/schema";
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

  const { headers, rows } = await parseSpreadsheet(file).catch(() => {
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
  return { user, form, clientId: clientId.data, file, headers, rows, mapping, targets: TARGET_FIELDS };
}

type Upload = Awaited<ReturnType<typeof readUpload>>;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function activeClient(clientId: string) {
  return and(eq(clients.id, clientId), eq(clients.status, "ACTIVE"), isNull(clients.deletedAt));
}

export async function inspectUpload(upload: Upload, connection: typeof db | Transaction = db) {
  const { rows, mapping, clientId } = upload;
  const externalIds = new Set<string>();
  const recordingUrlHashes = new Set<string>();
  const candidates = validateRows(rows, mapping, { externalIds, recordingUrlHashes }).validated;
  const ids = [...new Set(candidates.flatMap((row) => row.externalCallId ? [row.externalCallId] : []))];
  const hashes = [...new Set(candidates.flatMap((row) => row.recordingUrlHash ? [row.recordingUrlHash] : []))];

  for (let offset = 0; offset < Math.max(ids.length, hashes.length); offset += 1000) {
    const idChunk = ids.slice(offset, offset + 1000);
    const hashChunk = hashes.slice(offset, offset + 1000);
    const existing = await connection.select({
      externalId: calls.externalCallId,
      hash: calls.recordingUrlHash,
    }).from(calls).where(and(eq(calls.clientId, clientId), or(
      idChunk.length ? inArray(calls.externalCallId, idChunk) : undefined,
      hashChunk.length ? inArray(calls.recordingUrlHash, hashChunk) : undefined,
    )));
    for (const row of existing) {
      if (row.externalId) externalIds.add(row.externalId);
      if (row.hash) recordingUrlHashes.add(row.hash);
    }
  }

  const { validated, summary } = validateRows(rows, mapping, { externalIds, recordingUrlHashes });
  const reviewRow = (row: (typeof validated)[number], index: number) => ({
    rowNumber: row.rowNumber,
    valid: row.valid,
    errors: row.errors,
    duplicates: row.duplicates,
    recordingUrl: row.recordingUrl,
    data: rows[index],
  });
  return {
    validated,
    summary,
    preview: validated.slice(0, 25).map(reviewRow),
    invalidRows: validated.flatMap((row, index) =>
      !row.valid || row.duplicates.length ? [reviewRow(row, index)] : [],
    ),
  };
}

export async function commitUpload(upload: Upload) {
  const { form, file, clientId, mapping, user } = upload;
  const campaignId = z.uuid().safeParse(form.get("campaignId"));
  if (!campaignId.success) throw new AuthError("Select a valid campaign.", 400);
  const limit = Number(form.get("auditLimit") ?? 0);
  if (!Number.isInteger(limit) || limit < 0 || limit > 20000) {
    throw new AuthError("Enter a call limit from 1 to 20,000, or leave it blank.", 400);
  }
  const key = createHash("sha256")
    .update(JSON.stringify([campaignId.data, mapping, limit]))
    .update(Buffer.from(await file.arrayBuffer()))
    .digest("hex");
  const settings = await getWorkerSettings();

  return db.transaction(async (tx) => {
    const [client] = await tx.select().from(clients).where(activeClient(clientId)).for("update");
    if (!client) throw new AuthError("Client is unavailable.", 404);
    const [campaign] = await tx.select().from(campaigns).where(and(
      eq(campaigns.id, campaignId.data),
      eq(campaigns.clientId, clientId),
      eq(campaigns.status, "ACTIVE"),
    ));
    if (!campaign) throw new AuthError("Select an active campaign for this client.", 422);

    const [previous] = await tx.select().from(uploadBatches).where(and(
      eq(uploadBatches.clientId, clientId), eq(uploadBatches.idempotencyKey, key),
    ));
    if (previous) {
      return {
        imported: 0,
        duplicateFile: true,
        message: `${previous.importedRows} calls were queued in the original import.`,
        summary: {
          total: previous.totalRows,
          valid: previous.totalRows - previous.invalidRows - previous.duplicateRows,
          invalid: previous.invalidRows,
          duplicates: previous.duplicateRows,
        },
      };
    }

    const { validated, summary, invalidRows } = await inspectUpload(upload, tx);
    const selected = validated.filter((row) => row.valid && !row.duplicates.length);
    if (!selected.length) throw new AuthError("There are no new valid calls to import. Run the preview again to see row issues.", 422);
    const batchId = randomUUID();
    await tx.insert(uploadBatches).values({
      id: batchId,
      clientId,
      campaignId: campaign.id,
      fileName: file.name.slice(0, 255),
      fileSize: file.size,
      idempotencyKey: key,
      totalRows: summary.total,
      invalidRows: summary.invalid,
      duplicateRows: summary.duplicates,
      mapping,
      errors: invalidRows.map((row) => ({ rowNumber: row.rowNumber, issues: [...row.errors, ...row.duplicates] })),
      createdBy: user.id,
    });

    let imported = 0;
    const maxCalls = limit || selected.length;
    for (let offset = 0; offset < selected.length && imported < maxCalls; ) {
      const chunk = selected.slice(offset, offset + Math.min(500, maxCalls - imported));
      offset += chunk.length;
      const created = await tx.insert(calls).values(chunk.map((row) => {
        const { campaignName, ...fields } = row.normalized;
        return {
          ...fields,
          ref: `UP-${randomUUID().replaceAll("-", "").slice(0, 29)}`,
          clientId,
          campaignId: campaign.id,
          batchId,
          recordingUrl: row.recordingUrl!,
          language: fields.language || client.defaultLanguage,
          passingScore: campaign.passingScore ?? client.passingScore,
          metadata: campaignName ? { ...fields.metadata, campaignName } : fields.metadata,
          status: "QUEUED" as const,
        };
      })).onConflictDoNothing().returning({ id: calls.id });
      if (created.length) {
        await tx.insert(processingJobs).values(created.map(({ id }) => ({
          callId: id,
          clientId,
          stage: "fetch" as const,
          priority: 2,
          maxAttempts: settings.maxRetries,
        })));
      }
      imported += created.length;
      summary.valid -= chunk.length - created.length;
      summary.duplicates += chunk.length - created.length;
    }
    if (!imported) throw new AuthError("These calls have already been imported.", 422);
    await tx.update(uploadBatches).set({
      importedRows: imported,
      duplicateRows: summary.duplicates,
    }).where(eq(uploadBatches.id, batchId));
    return { imported, summary };
  });
}
