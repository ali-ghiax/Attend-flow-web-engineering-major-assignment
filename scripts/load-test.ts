import "dotenv/config";

async function main() {
  const started = Date.now();
  const url = process.env.APP_URL ?? "http://localhost:3000";
  const samples: number[] = [];
  let errors = 0;
  for (let i = 0; i < 20; i += 1) {
    const t0 = Date.now();
    const response = await fetch(`${url}/api/health`);
    samples.push(Date.now() - t0);
    if (!response.ok) errors += 1;
  }
  samples.sort((a, b) => a - b);
  const pct = (p: number) => samples[Math.min(samples.length - 1, Math.floor((p / 100) * samples.length))];
  console.log(JSON.stringify({
    target: `${url}/api/health`,
    requests: samples.length,
    elapsedMs: Date.now() - started,
    p50: pct(50),
    p95: pct(95),
    errorRate: errors / samples.length,
    note: "This records observed health-check latency only. Concurrent check-in and 15,000-row export figures must be measured separately.",
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
