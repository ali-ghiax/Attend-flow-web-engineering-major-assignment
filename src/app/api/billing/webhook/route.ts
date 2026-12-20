import { processBillingWebhook } from "@/domain/extensions";
import { toErrorBody } from "@/server/errors";

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  try {
    const raw = await request.text();
    const signature = request.headers.get("x-attendflow-signature") ?? "";
    const result = await processBillingWebhook(raw, signature);
    return Response.json(result);
  } catch (error) {
    const mapped = toErrorBody(error, requestId);
    return Response.json(mapped.body, { status: mapped.status });
  }
}
