const ALLOWED_PREFIXES = [
  "/",
  "/workspaces",
  "/platform",
  "/i/",
  "/s/",
  "/me",
  "/attend/",
  "/e/",
  "/invite/",
  "/account",
  "/sign-in",
];

export function safeReturnPath(raw: string | null | undefined, fallback = "/workspaces"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  if (raw.includes("://")) return fallback;
  const path = raw.split("?")[0] ?? raw;
  const allowed = path === "/" || ALLOWED_PREFIXES.filter((prefix) => prefix !== "/").some((prefix) => path === prefix || path.startsWith(prefix));
  return allowed ? raw : fallback;
}

export function toInternalPath(raw: string | null | undefined, fallback = "/workspaces"): string {
  if (!raw) return fallback;
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    try {
      const parsed = new URL(raw);
      return safeReturnPath(`${parsed.pathname}${parsed.search}`, fallback);
    } catch {
      return fallback;
    }
  }
  return safeReturnPath(raw, fallback);
}
