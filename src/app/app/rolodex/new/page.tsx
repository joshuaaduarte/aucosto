"use client";

import { useActionState, useState, type ReactNode } from "react";
import Link from "@/components/app-link";
import { FoldChevron, PageHeader, SegmentedButtons } from "@/components/ui";
import { createPersonAction, type RolodexFormState } from "../actions";

const CONTACT_KINDS = [
  { value: "person", label: "Person" },
  { value: "pet", label: "Pet" },
  { value: "organization", label: "Organization" },
  { value: "group", label: "Group" },
];

const RELATIONSHIP_TYPES = [
  { value: "", label: "Select type…" },
  { value: "family", label: "Family" },
  { value: "friend", label: "Friend" },
  { value: "coworker", label: "Coworker" },
  { value: "vendor", label: "Vendor" },
  { value: "acquaintance", label: "Acquaintance" },
  { value: "pet", label: "Pet" },
  { value: "organization", label: "Organization" },
  { value: "other", label: "Other" },
];

export default function NewPersonPage() {
  const [state, action, pending] = useActionState<RolodexFormState, FormData>(
    createPersonAction,
    undefined,
  );
  const [contactKind, setContactKind] = useState("person");

  return (
    <div className="space-y-6">
      <PageHeader title="Add contact" backHref="/app/rolodex" backLabel="Rolodex" />

      <form action={action} className="fade-in-delay-1 space-y-4">
        <input type="hidden" name="contactKind" value={contactKind} />

        {state?.error && (
          <p
            className="rounded-lg px-3 py-2 text-[0.875rem]"
            style={{ background: "var(--accent-tint)", color: "var(--accent-strong)" }}
          >
            {state.error}
          </p>
        )}

        <div className="space-y-3 rounded-xl p-4" style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}>
          <Field label="Name">
            <input name="displayName" type="text" required maxLength={200} autoComplete="name" autoCapitalize="words" className="field w-full" placeholder="How you refer to them" />
          </Field>
          <Field label="Relationship">
            <select name="relationshipType" className="field w-full">
              {RELATIONSHIP_TYPES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>

          <details className="group">
            <summary
              className="flex min-h-[2.5rem] cursor-pointer list-none items-center gap-2 text-[0.8125rem] [&::-webkit-details-marker]:hidden"
              style={{ color: "var(--text-muted)" }}
            >
              <FoldChevron />
              Birthday, notes, full name, pet or company
            </summary>
            <div className="space-y-3 pt-2">
              <Field label="Birthday">
                <input name="birthday" type="date" className="field" />
              </Field>
              <Field label="Notes">
                <textarea name="notes" rows={3} maxLength={5000} className="field w-full resize-none" placeholder="Anything to remember…" />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="First name">
                  <input name="firstName" type="text" maxLength={100} autoComplete="given-name" autoCapitalize="words" className="field w-full" />
                </Field>
                <Field label="Last name">
                  <input name="lastName" type="text" maxLength={100} autoComplete="family-name" autoCapitalize="words" className="field w-full" />
                </Field>
              </div>
              <Field label="Organization">
                <input name="organization" type="text" maxLength={200} autoComplete="organization" autoCapitalize="words" className="field w-full" />
              </Field>
              <div>
                <span className={labelClass} style={{ color: "var(--text-muted)" }}>
                  Kind
                </span>
                <SegmentedButtons aria-label="Kind" value={contactKind} onChange={setContactKind} options={CONTACT_KINDS} />
              </div>
            </div>
          </details>
        </div>

        <div className="flex gap-2">
          <button type="submit" disabled={pending} className="btn-ink">
            {pending ? "Adding…" : "Add contact"}
          </button>
          <Link href="/app/rolodex" className="btn-ghost">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

const labelClass = "mb-1 block text-[0.8125rem] font-medium";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={labelClass} style={{ color: "var(--text-muted)" }}>
        {label}
      </span>
      {children}
    </label>
  );
}
