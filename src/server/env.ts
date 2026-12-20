import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((value) => value === "true" || value === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  ATTENDFLOW_MODE: z.enum(["course", "enterprise"]).default("course"),
  APP_URL: z.string().url(),
  DATABASE_URL: z.string().min(1),
  MIGRATE_DATABASE_URL: z.string().min(1).optional(),
  AUTH_SECRET: z.string().min(16),
  AUTH_URL: z.string().url().optional(),
  EMAIL_FROM: z.string().min(3),
  EMAIL_SERVER: z.string().min(1),
  MAIL_MODE: z.enum(["catcher", "smtp"]).default("catcher"),
  MAIL_CATCHER_PORT: z.coerce.number().default(1025),
  FILE_STORAGE: z.enum(["local", "s3"]).default("local"),
  FILE_STORAGE_DIR: z.string().default("var/storage"),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  ALLOW_DEMO_SEED: bool,
  REQUIRE_PRIVILEGED_MFA: bool,
  DOWNLOAD_SIGNING_SECRET: z.string().min(16),
  FEATURE_BILLING: bool,
  FEATURE_NOTIFICATIONS: bool,
  FEATURE_OIDC: bool,
  FEATURE_ROSTER_API: bool,
  FEATURE_I18N: bool,
  FEATURE_BRANDING: bool,
  FEATURE_SUPPORT: bool,
  FEATURE_OVERSIGHT: bool,
  BILLING_LIVE: bool,
  BILLING_PROVIDER: z.string().default("sandbox"),
  WORKER_POLL_MS: z.coerce.number().default(1500),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.ALLOW_DEMO_SEED) {
    throw new Error("Demo seeding cannot be enabled in production.");
  }
  if (parsed.data.BILLING_LIVE) {
    throw new Error("Live billing is disabled in this build.");
  }
  cached = parsed.data;
  return cached;
}

export function isCourseMode(): boolean {
  return getEnv().ATTENDFLOW_MODE === "course";
}

export function featureEnabled(
  flag:
    | "FEATURE_BILLING"
    | "FEATURE_NOTIFICATIONS"
    | "FEATURE_OIDC"
    | "FEATURE_ROSTER_API"
    | "FEATURE_I18N"
    | "FEATURE_BRANDING"
    | "FEATURE_SUPPORT"
    | "FEATURE_OVERSIGHT",
): boolean {
  if (isCourseMode() && flag !== "FEATURE_NOTIFICATIONS") return false;
  return Boolean(getEnv()[flag]);
}
