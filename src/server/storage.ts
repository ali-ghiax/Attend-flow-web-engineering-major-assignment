import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { sha256 } from "@/server/crypto";
import { getEnv } from "@/server/env";

export type StoredObject = {
  key: string;
  bytes: Buffer;
  contentType: string;
  checksumSha256: string;
};

function localRoot() {
  return path.resolve(process.cwd(), getEnv().FILE_STORAGE_DIR);
}

export async function putPrivateObject(key: string, bytes: Buffer, contentType: string): Promise<StoredObject> {
  const env = getEnv();
  if (env.FILE_STORAGE === "s3") {
    throw new Error("S3 storage is configured but the live S3 adapter is not verified on this machine. Use FILE_STORAGE=local.");
  }
  const full = path.join(localRoot(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return { key, bytes, contentType, checksumSha256: sha256(bytes) };
}

export async function getPrivateObject(key: string): Promise<Buffer> {
  const env = getEnv();
  if (env.FILE_STORAGE === "s3") {
    throw new Error("S3 storage is configured but the live S3 adapter is not verified on this machine. Use FILE_STORAGE=local.");
  }
  return readFile(path.join(localRoot(), key));
}
