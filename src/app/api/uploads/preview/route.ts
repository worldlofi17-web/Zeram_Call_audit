import { randomUUID } from "node:crypto";
import { handleApiError, jsonOk } from "@/lib/http";
import { readUpload, previewUpload } from "@/lib/uploads";

export async function POST(request: Request) {
  try {
    const upload = await readUpload(request);
    const { summary, preview, invalidRows, eligibleCalls, duplicates } = await previewUpload(upload);
    return jsonOk({
      requestId: randomUUID(),
      fileName: upload.file.name,
      fileSize: upload.file.size,
      headers: upload.headers,
      mapping: upload.mapping,
      targets: upload.targets,
      summary,
      preview,
      invalidRows,
      eligibleCalls,
      duplicates,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
