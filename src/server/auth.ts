import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth from "next-auth";
import Nodemailer from "next-auth/providers/nodemailer";
import { prisma } from "@/server/db";
import { sendMail } from "@/server/mail";
import { safeReturnPath, toInternalPath } from "@/server/redirects";
import { consumeRateLimit } from "@/server/rate-limit";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "database", maxAge: 60 * 60 * 12 },
  trustHost: true,
  pages: {
    signIn: "/sign-in",
    verifyRequest: "/sign-in/verify",
    error: "/sign-in",
  },
  providers: [
    Nodemailer({
      server: process.env.EMAIL_SERVER,
      from: process.env.EMAIL_FROM,
      maxAge: 15 * 60,
      async sendVerificationRequest({ identifier, url }) {
        await consumeRateLimit(`auth:${identifier.toLowerCase()}`, 5, 15 * 60 * 1000);
        const safe = new URL(url);
        const callback = safe.searchParams.get("callbackUrl");
        if (callback) {
          safe.searchParams.set("callbackUrl", toInternalPath(callback, "/workspaces"));
        }
        await sendMail({
          to: identifier,
          subject: "Your AttendFlow sign-in link",
          text: `Use this one-time link within 15 minutes to sign in to AttendFlow:\n${safe.toString()}\n\nIf you did not request this, ignore the message.`,
          html: `<p>Use this one-time link within 15 minutes to sign in to AttendFlow.</p><p><a href="${safe.toString()}">Sign in</a></p>`,
        });
      },
    }),
  ],
  callbacks: {
    async signIn({ user }) {
      return Boolean(user.email);
    },
    async session({ session, user }) {
      if (session.user) {
        session.user.id = user.id;
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith("/")) return `${baseUrl}${safeReturnPath(url)}`;
      try {
        const parsed = new URL(url);
        if (parsed.origin === baseUrl) return `${baseUrl}${safeReturnPath(parsed.pathname + parsed.search)}`;
      } catch {
        return baseUrl;
      }
      return baseUrl;
    },
  },
});
