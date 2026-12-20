import { importRosterWithCredential } from "@/domain/extensions";
import { toErrorBody } from "@/server/errors";

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  try {
    const body = await request.json() as { societyId?: string; csv?: string; idempotencyKey?: string };
    const result = await importRosterWithCredential(
      request.headers.get("authorization"),
      String(body.societyId ?? ""),
      String(body.csv ?? ""),
      String(body.idempotencyKey ?? ""),
    );
    return Response.json(result);
  } catch (error) {
    const mapped = toErrorBody(error, requestId);
    return Response.json(mapped.body, { status: mapped.status });
  }
}
