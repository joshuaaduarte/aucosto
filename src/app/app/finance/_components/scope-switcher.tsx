"use client";

import { useTransition } from "react";
import { SegmentedButtons } from "@/components/ui";
import { switchFinanceScope } from "../actions";

/** Household ⇄ Just me. Only rendered when the viewer belongs to a household. */
export function FinanceScopeSwitcher({
  scope,
  householdName,
}: {
  scope: "household" | "personal";
  householdName: string;
}) {
  const [pending, start] = useTransition();
  const options: Array<{ value: "household" | "personal"; label: string }> = [
    { value: "household", label: householdName },
    { value: "personal", label: "Just me" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SegmentedButtons
        aria-label="Finance space"
        className={pending ? "pointer-events-none opacity-60" : ""}
        value={scope}
        onChange={(value) => {
          if (pending || value === scope) return;
          start(() => switchFinanceScope(value));
        }}
        options={options}
      />
      <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        {scope === "household"
          ? "Shared with everyone in the household."
          : "Only you can see this."}
      </p>
    </div>
  );
}
