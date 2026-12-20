import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { cookies } from "next/headers";
import * as OTPAuth from "otpauth";
import { prisma } from "@/server/db";
import { hashToken, randomToken, sha256 } from "@/server/crypto";
import { forbidden, invalid, unauthorized } from "@/server/errors";
import { getEnv } from "@/server/env";
import type { Actor } from "@/server/actor";

function key() {
  return scryptSync(getEnv().AUTH_SECRET, "attendflow-mfa", 32);
}

export function encryptSecret(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string) {
  const [iv, tag, data] = payload.split(".");
  if (!iv || !tag || !data) throw invalid("MFA secret is unreadable.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export async function beginMfaEnrollment(userId: string) {
  const secret = new OTPAuth.Secret({ size: 20 });
  await prisma.user.update({ where: { id: userId }, data: { mfaSecretEnc: encryptSecret(secret.base32) } });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const totp = new OTPAuth.TOTP({ issuer: "AttendFlow", label: user.email, secret });
  return { secret: secret.base32, uri: totp.toString() };
}

export async function confirmMfaEnrollment(userId: string, code: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.mfaSecretEnc) throw invalid("Start MFA enrollment first.");
  if (!verifyTotp(user.mfaSecretEnc, code)) throw invalid("That authentication code is not valid.");
  const recovery = Array.from({ length: 8 }, () => randomToken(6));
  await prisma.$transaction([
    prisma.recoveryCode.deleteMany({ where: { userId } }),
    prisma.recoveryCode.createMany({ data: recovery.map((item) => ({ userId, codeHash: hashToken(item) })) }),
    prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } }),
  ]);
  await markMfaVerified(userId, user.sessionVersion);
  return recovery;
}

export async function verifyMfaChallenge(userId: string, sessionVersion: number, code: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.mfaEnabled || !user.mfaSecretEnc) throw unauthorized();
  if (verifyTotp(user.mfaSecretEnc, code)) {
    await markMfaVerified(userId, sessionVersion);
    return;
  }
  const recovery = await prisma.recoveryCode.findFirst({ where: { userId, codeHash: hashToken(code.trim()), usedAt: null } });
  if (!recovery) throw invalid("That authentication code is not valid.");
  await prisma.recoveryCode.update({ where: { id: recovery.id }, data: { usedAt: new Date() } });
  await markMfaVerified(userId, sessionVersion);
}

function verifyTotp(secretEnc: string, code: string) {
  const totp = new OTPAuth.TOTP({ issuer: "AttendFlow", label: "AttendFlow", secret: OTPAuth.Secret.fromBase32(decryptSecret(secretEnc)) });
  return totp.validate({ token: code.replace(/\s/g, ""), window: 1 }) !== null;
}

export async function markMfaVerified(userId: string, sessionVersion: number) {
  (await cookies()).set("attendflow.mfa", `${userId}:${sessionVersion}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: getEnv().NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function requireSignedInUser() {
  const { auth } = await import("@/server/auth");
  const session = await auth();
  if (!session?.user?.id) throw unauthorized();
  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) throw unauthorized();
  return user;
}

export function assertPrivilegedMfa(actor: Actor) {
  if (getEnv().REQUIRE_PRIVILEGED_MFA && actor.platformAdmin && !actor.mfaEnabled) {
    throw forbidden("Privileged accounts must enroll multi-factor authentication.");
  }
}

void sha256;
