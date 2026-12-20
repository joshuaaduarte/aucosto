-- Index for the event log's most common read: one person's events of one
-- type, newest first (listEventsOfTypeSince, findLatestEvent,
-- listEventsForRefs in src/lib/services/events.ts). Today alone runs ~70 of
-- these per load; without this index each one walks the person's whole log
-- through ("userId", "at") and filters by type, which gets slower as the
-- phone keeps adding app-open, stop and health rows.
--
-- Idempotent and non-blocking (CONCURRENTLY: no lock on writes while it
-- builds). CONCURRENTLY can't run inside a transaction, so run it as its own
-- statement:
--   psql "$DIRECT_URL" -f scripts/create-event-type-index.sql
--   (or: npx tsx --env-file=.env scripts/apply-sql.ts scripts/create-event-type-index.sql)
-- Name matches what `prisma migrate` would generate for the @@index in
-- prisma/schema/events.prisma.

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Event_userId_type_at_idx" ON "Event" ("userId", "type", "at");
