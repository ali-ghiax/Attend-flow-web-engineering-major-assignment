import { PublicHeader } from "@/components/shell";

export default function VerifyPage() {
  return (
    <>
      <PublicHeader />
      <main id="main" className="page auth-wrap">
        <div className="card auth-card">
          <p className="page-kicker">Check your inbox</p>
          <h1>Check your email</h1>
          <p>A one-time sign-in link is on its way. It can be used once and expires in 15 minutes.</p>
        </div>
      </main>
    </>
  );
}
