export function nowUtc(): Date {
  return new Date();
}

export function formatInZone(date: Date, timeZone: string, locale = "en-PK"): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatDateInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function formatTimeInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function yearMonthInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return `${year}-${month}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export type EventWindowState = "scheduled" | "open" | "expired" | "paused" | "closed" | "cancelled" | "draft" | "archived";

export function deriveEventView(input: {
  status: string;
  opensAt: Date;
  closesAt: Date;
  now?: Date;
}): EventWindowState {
  const now = input.now ?? new Date();
  if (input.status === "DRAFT") return "draft";
  if (input.status === "ARCHIVED") return "archived";
  if (input.status === "CANCELLED") return "cancelled";
  if (input.status === "CLOSED") return "closed";
  if (input.status === "PAUSED") return "paused";
  if (now < input.opensAt) return "scheduled";
  if (now >= input.closesAt) return "expired";
  return "open";
}

export function fromZonedLocal(local: string, timeZone: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!match) {
    const fallback = new Date(local);
    if (Number.isNaN(fallback.getTime())) throw new Error("Enter valid dates and times.");
    return fallback;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  let utc = Date.UTC(year, month - 1, day, hour, minute);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utc));
    const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    const shown = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"));
    const wanted = Date.UTC(year, month - 1, day, hour, minute);
    utc += wanted - shown;
  }
  return new Date(utc);
}

export function collectionAccepts(input: {
  status: string;
  opensAt: Date;
  closesAt: Date;
  now?: Date;
}): boolean {
  return deriveEventView(input) === "open" && input.status === "PUBLISHED";
}
