// Pin the server runtime to the app's display timezone.
//
// Timestamps are stored in UTC and that doesn't change. But Server
// Components format dates with toLocale*() and compute "today"/week
// boundaries in *server-local* time — on Vercel that's UTC, which shifts
// every rendered time and can put entries on the wrong day. Node re-reads
// process.env.TZ on assignment (POSIX), so setting it here at boot makes
// all server-side Date math run in the owner's timezone, matching what
// the browser shows client-side.
//
// Set UNCONDITIONALLY: hosting platforms (Vercel included) often ship with
// TZ already set to UTC, so deferring to a pre-existing TZ silently keeps
// the bug. APP_TIMEZONE is the only supported override.
//
// This is the home zone. While the owner travels, src/lib/server-zone.ts moves
// it to the zone their phone reports.
//
// The same boot also keeps the first request cheap. Prisma's query compiler is
// WebAssembly, and Node spends about 0.4 s of CPU on other threads optimizing it
// during a server's first queries. Our servers answer a few requests and stop, so
// that never pays off, and Vercel's free plan counts it. A bigger budget puts it
// off until a server has been busy for a good while. Measured 2027-01-02: the
// first database request fell from about 730 to 370 ms of CPU, a first pause screen
// from about 1240 to 880, and later requests didn't change. Only a hint to V8: if Node ever drops the flag, it is ignored.
const WASM_TIERING_BUDGET = 1_000_000_000;

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    process.env.TZ = process.env.APP_TIMEZONE ?? "America/Los_Angeles";
    console.log(`[instrumentation] server timezone pinned to ${process.env.TZ}`);
    try {
      const { setFlagsFromString } = await import("node:v8");
      setFlagsFromString(`--wasm-tiering-budget=${WASM_TIERING_BUDGET}`);
    } catch {
      // Startup only costs more CPU without it.
    }
  }
}
