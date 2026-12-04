import { handleApiError, jsonOk } from "@/lib/http";
import { commitUpload, readUpload } from "@/lib/uploads";

export async function POST(request: Request) {
  try {
    return jsonOk(await commitUpload(await readUpload(request)));
  } catch (error) {
    return handleApiError(error);
  }
}
