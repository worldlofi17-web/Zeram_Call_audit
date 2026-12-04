import { handleApiError, jsonOk } from "@/lib/http";
import { readUpload, inspectUpload } from "@/lib/uploads";

export async function POST(request: Request) {
  try {
    const upload = await readUpload(request);
    const { summary, preview, invalidRows } = await inspectUpload(upload);
    return jsonOk({
      fileName: upload.file.name,
      fileSize: upload.file.size,
      headers: upload.headers,
      mapping: upload.mapping,
      targets: upload.targets,
      summary,
      preview,
      invalidRows,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
