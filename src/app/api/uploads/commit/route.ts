import { wakeWorkerAfterResponse } from "@/lib/worker-trigger";
import { handleApiError, jsonOk } from "@/lib/http";
import { commitUpload, readUpload } from "@/lib/uploads";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const upload = await readUpload(request);
    const result = await commitUpload(upload);
    if (result.imported && !result.replayed) wakeWorkerAfterResponse();
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
