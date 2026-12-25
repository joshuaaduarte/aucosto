// Each room of his apartment and what it's working toward: one line and one
// bar per room, open to see everything the room can have. The loft fills with
// focus hours; the other four from their own good days. Rules:
// src/lib/mini-me-rooms.ts. Server-safe.

import { Card, FoldChevron, SectionLabel } from "@/components/ui";
import { hoursLabel, type EarningView } from "@/lib/mini-me-earning";

const text = { color: "var(--text)" };
const muted = { color: "var(--text-muted)" };
const faint = { color: "var(--text-faint)" };

function Row({ name, line, pct, testId, children }: { name: string; line: string; pct: number; testId: string; children: React.ReactNode }) {
  return (
    <li className="border-t first:border-t-0" style={{ borderColor: "var(--border-soft)" }}>
      <details className="group" data-testid={testId}>
        <summary className="cursor-pointer list-none space-y-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="block text-[0.875rem] font-semibold" style={text}>
                {name}
              </span>
              <span className="block text-[0.8125rem]" style={muted}>
                {line}
              </span>
            </span>
            <FoldChevron />
          </span>
          <span className="block h-1.5 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }} aria-hidden>
            <span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: "var(--accent)" }} />
          </span>
        </summary>
        {children}
      </details>
    </li>
  );
}

export function Rooms({ rooms, hours, next }: { rooms: EarningView["rooms"]; hours: number; next: EarningView["next"] }) {
  return (
    <Card as="section" padding="none" data-testid="mini-room-ladders">
      <SectionLabel as="h2" className="px-4 pt-4">
        Room by room
      </SectionLabel>
      <ul>
        <Row
          name="Loft"
          line={next ? `Focus opens the big things. Next: ${next.name.charAt(0).toLowerCase()}${next.name.slice(1)} in ${hoursLabel(next.hoursLeft)}.` : "Focus filled it."}
          pct={next?.pct ?? 100}
          testId="mini-ladder-loft"
        >
          <p className="px-4 pb-4 text-[0.8125rem]" style={muted}>
            {hoursLabel(hours)} of focus so far. The desk, printer and workbench stand up here, and focus also opens a few things in the other rooms. Every step is under Journey, and what your tasks build is under Builds.
          </p>
        </Row>
        {rooms.map((room) => {
          const ready = room.items.find((item) => item.state === "ready");
          return (
            <Row
              key={room.room}
              name={room.name}
              line={
                ready
                  ? `${ready.name} is ready to open.`
                  : room.next
                    ? `${room.next.line}: ${room.next.name.charAt(0).toLowerCase()}${room.next.name.slice(1)}.`
                    : "It has everything."
              }
              pct={ready || !room.next ? 100 : room.next.pct}
              testId={`mini-ladder-${room.room}`}
            >
              <ul className="space-y-3 px-4 pb-4">
                {room.items.map((item) => {
                  const got = item.state === "open" || item.state === "ready";
                  return (
                    <li key={item.key} className="flex items-start gap-3" data-state={item.state}>
                      <span className="text-[1.25rem] leading-none" style={{ filter: got ? undefined : "grayscale(1)", opacity: got ? 1 : 0.55 }} aria-hidden>
                        {item.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[0.8125rem] font-medium" style={got ? text : muted}>
                          {item.name}
                        </span>
                        <span className="block text-[0.75rem]" style={faint}>
                          {item.state === "open" ? item.blurb : item.state === "ready" ? "Ready to open" : `${item.left} to go`}
                        </span>
                      </span>
                      <span className="shrink-0 text-[0.75rem] tabular-nums" style={faint}>
                        {item.days} days
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Row>
          );
        })}
      </ul>
    </Card>
  );
}
