// The simulator copy's made-up data (scripts/sim/sim.sh). Refuses any database
// that isn't the throwaway one on this Mac.
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL ?? "http://unset");
if (url.hostname !== "127.0.0.1" || url.port !== "54377") throw new Error("Not the simulator database");
const db = new pg.Client({ connectionString: url.href });
await db.connect();
const email = process.env.SEED_USER_EMAIL;
const [what, label, category] = process.argv.slice(2);
const user = async () => (await db.query('select id from "User" where email=$1', [email])).rows[0].id;

if (what === "setup") {
  // The tables and columns the app makes with raw SQL rather than migrations.
  for (const f of readdirSync("scripts").filter((n) => /^(create-|consolidate-).*\.sql$/.test(n)).sort()) {
    try {
      await db.query(readFileSync(`scripts/${f}`, "utf8"));
      console.log("ok  ", f);
    } catch (e) {
      console.log("skip", f, "-", e.message);
    }
  }
} else if (what === "person") {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  await db.query('update "User" set timezone=$2 where email=$1', [email, tz]);
} else if (what === "timer") {
  const id = await user();
  await db.query('delete from "TimeEntry" where "userId"=$1 and "endedAt" is null', [id]);
  if (label)
    await db.query(
      `insert into "TimeEntry"(id,"userId",label,category,"startedAt") values ($1,$2,$3,$4,(now() at time zone 'utc') - interval '2 min')`,
      [randomUUID(), id, label, category || null],
    );
  // An open screen redraws itself when a new event shows up (live-refresh.tsx).
  await db.query(
    `insert into "Event"(id,"userId",tool,type,meta,at) values ($1,$2,'time',$3,$4,now() at time zone 'utc')`,
    [randomUUID(), id, label ? "time.started" : "time.stopped", JSON.stringify({ label: label ?? "" })],
  );
  console.log(label ? `Timer running: ${label}` : "No timer running");
} else throw new Error("setup | person | timer");
await db.end();
