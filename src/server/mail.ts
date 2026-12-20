import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { getEnv } from "@/server/env";

export type CaughtMail = {
  id: string;
  to: string;
  from: string;
  subject: string;
  text: string;
  html?: string;
  receivedAt: string;
};

const mailDir = () => path.join(process.cwd(), "var", "mail");

export async function storeCaughtMail(mail: Omit<CaughtMail, "id" | "receivedAt">): Promise<CaughtMail> {
  await mkdir(mailDir(), { recursive: true });
  const record: CaughtMail = {
    ...mail,
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    receivedAt: new Date().toISOString(),
  };
  await writeFile(path.join(mailDir(), `${record.id}.json`), JSON.stringify(record, null, 2), "utf8");
  return record;
}

export async function listCaughtMail(): Promise<CaughtMail[]> {
  try {
    const files = await readdir(mailDir());
    const items = await Promise.all(
      files
        .filter((file) => file.endsWith(".json"))
        .map(async (file) => JSON.parse(await readFile(path.join(mailDir(), file), "utf8")) as CaughtMail),
    );
    return items.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  } catch {
    return [];
  }
}

export async function sendMail(input: { to: string; subject: string; text: string; html?: string }) {
  const env = getEnv();
  if (env.MAIL_MODE === "catcher" || env.NODE_ENV !== "production") {
    await storeCaughtMail({
      to: input.to,
      from: env.EMAIL_FROM,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
  }
  if (env.MAIL_MODE === "smtp" || env.NODE_ENV === "production") {
    const transport = nodemailer.createTransport(env.EMAIL_SERVER);
    await transport.sendMail({
      from: env.EMAIL_FROM,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
  } else {
    try {
      const transport = nodemailer.createTransport(env.EMAIL_SERVER);
      await transport.sendMail({
        from: env.EMAIL_FROM,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });
    } catch {
      // Local catcher storage is the source of truth when SMTP is down.
    }
  }
}
