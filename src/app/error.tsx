"use client";

export default function ErrorPage({ error }: { error: Error }) {
  return (
    <main id="main" className="page">
      <div className="card">
        <p className="page-kicker">Request failed</p>
        <h1>Something went wrong</h1>
        <p className="banner banner-error">{error.message || "The request could not be completed."}</p>
      </div>
    </main>
  );
}
