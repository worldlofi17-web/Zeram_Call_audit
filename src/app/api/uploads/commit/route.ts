import { wakeWorkerAfterResponse } from "@/lib/worker-trigger";
import { handleApiError, jsonOk } from "@/lib/http";
import { commitUpload, readUpload } from "@/lib/uploads";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const result = await commitUpload(await readUpload(request));
    if (result.imported) wakeWorkerAfterResponse();
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
