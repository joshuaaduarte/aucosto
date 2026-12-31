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
const event = (id, tool, type, ref, meta) =>
  db.query(`insert into "Event"(id,"userId",tool,type,"refId",meta,at) values ($1,$2,$3,$4,$5,$6,now() at time zone 'utc')`, [randomUUID(), id, tool, type, ref, JSON.stringify(meta)]);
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
  await event(id, "time", label ? "time.started" : "time.stopped", null, { label: label ?? "" });
  console.log(label ? `Timer running: ${label}` : "No timer running");
} else if (what === "place") {
  // Where the phone says he is: "place Work", or "place" for home.
  const id = await user();
  await db.query(`insert into "LocationEvent"(id,"userId",place,kind,"occurredAt","createdAt") values ($1,$2,$3,'arrive',now() at time zone 'utc',now() at time zone 'utc')`, [randomUUID(), id, label || "Home"]);
  await event(id, "location", "location.arrive", null, { place: label || "Home" });
  console.log(`At ${label || "Home"}`);
} else if (what === "earn") {
  // A step of his room, opened: "earn printer", "earn woodshop" (keys in src/lib/mini-me-earning.ts).
  await event(await user(), "mini", "mini.reward_opened", label, { kind: "step", item: null, receipt: "" });
  console.log(`Opened: ${label}`);
} else throw new Error("setup | person | timer | place | earn");
await db.end();
