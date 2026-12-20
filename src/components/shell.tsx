import Link from "next/link";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/actions";

function Brand({ href }: { href: string }) {
  return (
    <Link className="brand" href={href}>
      <span className="brand-mark" aria-hidden="true">
        AF
      </span>
      <span className="brand-copy">
        <strong>AttendFlow</strong>
        <span>University attendance</span>
      </span>
    </Link>
  );
}

export function PublicHeader() {
  return (
    <header className="app-header">
      <Brand href="/" />
      <nav className="app-nav" aria-label="Public">
        <Link href="/pricing">Pricing</Link>
        <Link className="btn btn-header" href="/sign-in">
          Sign in
        </Link>
      </nav>
    </header>
  );
}

export function AppHeader({
  title,
  links,
}: {
  title: string;
  links: Array<{ href: string; label: string }>;
}) {
  return (
    <header className="app-header">
      <div>
        <Brand href="/workspaces" />
        <p className="workspace-chip">{title}</p>
      </div>
      <nav className="app-nav" aria-label="Workspace">
        {links.map((link) => (
          <Link key={link.href} href={link.href}>
            {link.label}
          </Link>
        ))}
        <Link href="/account/sessions">Sessions</Link>
        <Link href="/account/mfa">Security</Link>
        <form action={signOutAction}>
          <button className="btn btn-header" type="submit">
            Sign out
          </button>
        </form>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          <strong>AttendFlow</strong>
          <span>Attendance claims for university events in Pakistan.</span>
        </div>
        <p>A QR scan or receipt does not prove physical presence.</p>
      </div>
    </footer>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="card">
      <h2>{title}</h2>
      <p className="muted">{body}</p>
    </div>
  );
}

export function PageHeader({
  kicker,
  title,
  description,
  actions,
}: {
  kicker?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      {kicker ? <p className="page-kicker">{kicker}</p> : null}
      <div className="page-header-row">
        <div>
          <h1>{title}</h1>
          {description ? <p className="muted">{description}</p> : null}
        </div>
        {actions}
      </div>
    </div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase().replaceAll("_", " ");
  const tone =
    ["approved", "active", "published", "paid", "open", "succeeded"].includes(normalized) ||
    value.toUpperCase() === "APPROVED" ||
    value.toUpperCase() === "ACTIVE"
      ? "ok"
      : ["rejected", "archived", "cancelled", "canceled", "suspended", "inactive"].includes(normalized)
        ? "danger"
        : ["pending", "paused", "flagged", "draft", "upcoming", "closed"].includes(normalized)
          ? "warn"
          : "info";
  return <span className={`badge badge-${tone}`}>{value.replaceAll("_", " ")}</span>;
}
