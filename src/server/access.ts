import { cookies } from "next/headers";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { forbidden, unauthorized } from "@/server/errors";
import { getEnv } from "@/server/env";
import type { Actor } from "@/server/actor";

export type { Actor, WorkspaceRole } from "@/server/actor";
export {
  institutionBySlug,
  loadWorkspaces,
  organiserScope,
  requireCoordinator,
  requireInstitutionAdmin,
  requireInstitutionReadable,
  requireSocietyAccess,
  societyFilter,
} from "@/server/policy";
export type { OrganiserScope, Tx } from "@/server/policy";

async function sessionCookieToken() {
  const jar = await cookies();
  return jar.get("authjs.session-token")?.value ?? jar.get("__Secure-authjs.session-token")?.value ?? null;
}

export async function requireActor(options?: { allowPendingMfa?: boolean }): Promise<Actor> {
  const session = await auth();
  if (!session?.user?.id) throw unauthorized();
  const token = await sessionCookieToken();
  if (!token) throw unauthorized("Your session is no longer valid.");
  const dbSession = await prisma.session.findUnique({ where: { sessionToken: token } });
  if (!dbSession || dbSession.userId !== session.user.id || dbSession.expires < new Date()) {
    throw unauthorized("Your session has ended.");
  }
  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) throw unauthorized("Your session is no longer valid.");
  const mfaCookie = (await cookies()).get("attendflow.mfa")?.value;
  const mfaVerified = user.mfaEnabled ? mfaCookie === `${user.id}:${user.sessionVersion}` : true;
  const privileged = user.platformRole === "PLATFORM_ADMIN";
  if (getEnv().REQUIRE_PRIVILEGED_MFA && privileged && !user.mfaEnabled) {
    throw forbidden("Privileged accounts must enroll multi-factor authentication.");
  }
  if (user.mfaEnabled && !mfaVerified && !options?.allowPendingMfa) {
    throw forbidden("Confirm multi-factor authentication to continue.");
  }
  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    platformAdmin: privileged,
    sessionVersion: user.sessionVersion,
    mfaEnabled: user.mfaEnabled,
    mfaVerified,
  };
}

export async function assertActiveSession(actor: Actor, sessionToken?: string) {
  if (!sessionToken) return;
  const session = await prisma.session.findUnique({ where: { sessionToken } });
  if (!session || session.userId !== actor.userId || session.expires < new Date()) {
    throw unauthorized("Your session has ended.");
  }
}
