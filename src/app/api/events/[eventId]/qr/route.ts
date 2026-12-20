import { eventQr, resolvePublicEvent } from "@/domain/events";
import { requireActor, requireSocietyAccess } from "@/server/access";
import { toErrorBody } from "@/server/errors";

export async function GET(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActor();
    const { eventId } = await context.params;
    const url = new URL(request.url);
    const token = url.searchParams.get("token");
    const format = url.searchParams.get("format") === "svg" ? "svg" : "png";
    if (!token) return Response.json({ error: { code: "INVALID", message: "A current event token is required." } }, { status: 422 });
    const resolved = await resolvePublicEvent(token);
    if (resolved.event.id !== eventId) {
      return Response.json({ error: { code: "NOT_FOUND", message: "The requested item was not found." } }, { status: 404 });
    }
    await requireSocietyAccess(actor, resolved.institutionId, resolved.event.societyId);
    const qr = await eventQr(token, format);
    const body = typeof qr.body === "string" ? qr.body : new Uint8Array(qr.body);
    return new Response(body, { headers: { "content-type": qr.contentType, "cache-control": "no-store" } });
  } catch (error) {
    const mapped = toErrorBody(error, requestId);
    return Response.json(mapped.body, { status: mapped.status });
  }
}
