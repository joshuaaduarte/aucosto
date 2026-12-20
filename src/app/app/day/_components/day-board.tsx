"use client";

import { useState } from "react";
import type { StopView } from "../_lib";
import { DayMap } from "./day-map";
import { DayTimeline } from "./day-timeline";

export function DayBoard({ stops, day }: { stops: StopView[]; day: string }) {
  const [active, setActive] = useState<string | null>(null);
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <div className="lg:order-2 lg:sticky lg:top-4">
        <DayMap stops={stops} active={active} onSelect={setActive} />
      </div>
      <DayTimeline stops={stops} day={day} active={active} onActive={setActive} />
    </div>
  );
}
