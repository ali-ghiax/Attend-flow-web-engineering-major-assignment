import { PublicHeader } from "@/components/shell";

export default function NotFound() {
  return (
    <>
      <PublicHeader />
      <main id="main" className="page">
        <div className="card">
          <p className="page-kicker">Unavailable</p>
          <h1>Not found</h1>
          <p>The page or record is unavailable for this account.</p>
        </div>
      </main>
    </>
  );
}
