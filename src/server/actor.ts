export type Actor = {
  userId: string;
  email: string;
  name: string | null;
  platformAdmin: boolean;
  sessionVersion: number;
  mfaEnabled: boolean;
  mfaVerified: boolean;
};

export type WorkspaceRole = "PLATFORM_ADMIN" | "INSTITUTION_ADMIN" | "COORDINATOR" | "STUDENT";
