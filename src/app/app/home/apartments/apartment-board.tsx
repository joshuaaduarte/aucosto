"use client";

// The apartment list: paste a listing to add a place, four numbers per place,
// what it fails, what to ask, a rating from each person, and the move dates.

import { useState, useTransition, type ReactNode } from "react";
import {
  AddButton,
  Card,
  EmptyState,
  SectionLabel,
  SegmentedButtons,
  StatGrid,
  StatTile,
  sectionLabelClass,
  sectionLabelStyle,
} from "@/components/ui";
import {
  APARTMENT_STATUSES,
  EMPTY_APARTMENT,
  RATINGS,
  RATING_LABEL,
  STATUS_LABEL,
  apartmentCost,
  apartmentFit,
  driveUrl,
  parseListing,
  sortApartments,
  type Apartment,
  type ApartmentInput,
  type ApartmentSort,
  type ApartmentStatus,
  type MovePlan,
  type MoveStep,
  type Rating,
  type YesNoAsk,
} from "@/lib/apartments";
import { whenLabel } from "@/lib/deadlines";
import { formatUSDFromCents } from "@/lib/money";
import { rateApartmentAction, removeApartmentAction, saveApartmentAction, saveMovePlanAction } from "./actions";

const muted = { color: "var(--text-muted)" } as const;
const faint = { color: "var(--text-faint)" } as const;
const attention = { color: "var(--attention)" } as const;

const dollars = (cents: number) => formatUSDFromCents(cents).replace(/\.\d\d$/, "");
const toText = (value: number | null) => (value === null ? "" : String(value));
const centsText = (value: number | null) => (value === null ? "" : String(value / 100));
function toNumber(text: string): number | null {
  const value = Number(text.replace(/[$,\s]/g, ""));
  return text.trim() === "" || !Number.isFinite(value) ? null : value;
}
function toCents(text: string): number | null {
  const value = toNumber(text);
  return value === null ? null : Math.round(value * 100);
}
/** ISO moment → the browser's own "YYYY-MM-DDTHH:mm" for a datetime-local field. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function toInput(apartment: Apartment): ApartmentInput {
  const { id: _id, ratings: _ratings, ...input } = apartment;
  void _id;
  void _ratings;
  return input;
}

export function ApartmentBoard({
  apartments,
  plan,
  steps,
  viewerId,
  names,
}: {
  apartments: Apartment[];
  plan: MovePlan;
  steps: MoveStep[];
  viewerId: string;
  names: Record<string, string>;
}) {
  const [sort, setSort] = useState<ApartmentSort>("best");
  const [editing, setEditing] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const current = apartments.find((a) => a.current) ?? null;
  const rows = sortApartments(apartments, plan, sort);

  const card = (apartment: Apartment) =>
    editing === apartment.id ? (
      <ApartmentForm key={apartment.id} id={apartment.id} initial={toInput(apartment)} onClose={() => setEditing(null)} />
    ) : (
      <ApartmentCard
        key={apartment.id}
        apartment={apartment}
        current={current}
        plan={plan}
        viewerId={viewerId}
        names={names}
        onEdit={() => setEditing(apartment.id)}
      />
    );

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <SectionLabel
          as="h2"
          action={
            <button type="button" className="btn-ghost" onClick={() => setPlanning(!planning)} aria-expanded={planning}>
              {planning ? "Close" : "Dates and must-haves"}
            </button>
          }
        >
          The move
        </SectionLabel>
        {planning ? <PlanForm plan={plan} onClose={() => setPlanning(false)} /> : null}
        {steps.length > 0 ? (
          <Card padding="none" as="ol">
            {steps.map((step) => (
              <li
                key={step.key}
                className="flex items-baseline justify-between gap-3 border-t px-4 py-2.5 text-[0.875rem] first:border-t-0"
                style={{ borderColor: "var(--border-faint)" }}
              >
                <span style={step.days < 0 ? faint : { color: "var(--text)" }}>{step.title}</span>
                <span className="text-right text-[0.75rem]" style={step.days >= 0 && step.days <= 7 ? attention : faint}>
                  {step.dateLabel} · {whenLabel(step.days)}
                </span>
              </li>
            ))}
          </Card>
        ) : !planning ? (
          <p className="text-[0.8125rem]" style={muted}>
            Set the day your lease ends and this counts back to giving notice, touring and booking movers.
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        {editing === "new" ? (
          <ApartmentForm initial={EMPTY_APARTMENT} onClose={() => setEditing(null)} />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {rows.length > 1 ? (
              <SegmentedButtons
                aria-label="Sort places"
                value={sort}
                onChange={setSort}
                options={[
                  { value: "best", label: "Best" },
                  { value: "cost", label: "Cheapest" },
                  { value: "drive", label: "Shortest drive" },
                ]}
              />
            ) : (
              <span />
            )}
            <AddButton label="New place" onClick={() => setEditing("new")} />
          </div>
        )}
        {current ? card(current) : null}
        {rows.map(card)}
        {rows.length === 0 && editing !== "new" ? (
          <EmptyState
            icon="🏢"
            title="No places yet"
            body={
              current
                ? "Paste a listing and it gets compared with where you live now."
                : "Paste a listing to add one. Add where you live now too, and every place is compared with it."
            }
          />
        ) : null}
      </section>
    </div>
  );
}

function ApartmentCard({
  apartment,
  current,
  plan,
  viewerId,
  names,
  onEdit,
}: {
  apartment: Apartment;
  current: Apartment | null;
  plan: MovePlan;
  viewerId: string;
  names: Record<string, string>;
  onEdit: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  // The tap shows at once and never waits for the page redraw behind it.
  const [tapped, setTapped] = useState<{ value: Rating | null } | null>(null);
  const cost = apartmentCost(apartment, plan);
  const { fails, ask } = apartmentFit(apartment, plan);
  const base = current && !apartment.current ? apartmentCost(current, plan) : null;
  // A total that misses the drive would look cheaper than it is, so it isn't compared.
  const driveMissing = cost.totalCents !== null && cost.commuteCents === null;
  const diff =
    base?.totalCents != null && base.commuteCents !== null && cost.totalCents !== null && !driveMissing
      ? cost.totalCents - base.totalCents
      : null;
  const mine = tapped ? tapped.value : (apartment.ratings[viewerId] ?? null);
  const others = Object.entries(apartment.ratings).filter(([id]) => id !== viewerId);
  const drive = driveUrl(apartment.address, plan.workAddress);
  const out = apartment.status === "passed" || fails.length > 0;
  const facts = [
    apartment.beds === null ? null : apartment.beds === 0 ? "Studio" : `${apartment.beds} bed`,
    apartment.baths === null ? null : `${apartment.baths} bath`,
    apartment.sqft === null ? null : `${apartment.sqft.toLocaleString("en-US")} sq ft`,
    apartment.current ? null : STATUS_LABEL[apartment.status],
  ].filter(Boolean);

  const rate = async (value: Rating | null) => {
    setTapped({ value });
    setError(null);
    const result = await rateApartmentAction(apartment.id, value).catch(() => ({
      ok: false as const,
      error: "Could not save that. Check your connection.",
    }));
    if (!result.ok) {
      setTapped(null);
      setError(result.error);
    }
  };

  return (
    <Card as="article" padding="none" tone={apartment.current ? "tint" : "plain"} data-testid="apartment-card">
      <div className="space-y-3 p-4" style={out && !apartment.current ? { opacity: 0.75 } : undefined}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[1rem] font-semibold" style={{ color: "var(--text)" }}>
              {apartment.name}
              {apartment.current ? <span className="text-[0.75rem] font-normal" style={muted}> · where you live now</span> : null}
            </p>
            <p className="text-[0.75rem]" style={faint}>
              {facts.join(" · ")}
            </p>
          </div>
          <button type="button" className="btn-ghost shrink-0" onClick={onEdit}>
            Edit
          </button>
        </div>

        <StatGrid columns={4} aria-label={`Monthly numbers for ${apartment.name}`}>
          <StatTile
            label="Total a month"
            value={cost.totalCents === null ? "?" : dollars(cost.totalCents)}
            hint={
              driveMissing
                ? "without the drive"
                : diff === null
                ? undefined
                : diff === 0
                  ? "same as now"
                  : `${dollars(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than now`
            }
          />
          <StatTile
            label="Rent"
            value={apartment.rentCents === null ? "?" : dollars(apartment.rentCents)}
            hint={
              cost.housingCents !== null && apartment.rentCents !== null && cost.housingCents > apartment.rentCents
                ? `${dollars(cost.housingCents - apartment.rentCents)} extras`
                : undefined
            }
          />
          <StatTile
            label="Drive"
            value={cost.commuteHours === null ? "?" : cost.commuteHours}
            unit={cost.commuteHours === null ? undefined : "h a month"}
            hint={apartment.commuteMinutes === null ? undefined : `${apartment.commuteMinutes} min each way`}
          />
          <StatTile label="Gas and tolls" value={cost.commuteCents === null ? "?" : dollars(cost.commuteCents)} />
        </StatGrid>

        {fails.length > 0 && !apartment.current ? (
          <p className="text-[0.8125rem]" style={attention}>
            {fails.join(" · ")}
          </p>
        ) : null}
        {ask.length > 0 && apartment.status !== "passed" && !apartment.current ? (
          <p className="text-[0.8125rem]" style={muted}>
            Still to find out: {ask.map((item) => item.replace(/\?$/, "").toLowerCase()).join(", ")}
          </p>
        ) : null}
        {apartment.tourAt ? (
          <p className="text-[0.8125rem]" style={{ color: "var(--text)" }} suppressHydrationWarning>
            Tour{" "}
            {new Date(apartment.tourAt).toLocaleString("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
          </p>
        ) : null}
        {apartment.notes ? (
          <p className="whitespace-pre-line text-[0.8125rem]" style={muted}>
            {apartment.notes}
          </p>
        ) : null}

        {!apartment.current ? (
          <div className="flex flex-wrap items-center gap-2">
            {RATINGS.map((rating) => (
              <button
                key={rating}
                type="button"
                className="chip"
                aria-pressed={mine === rating}
                style={mine === rating ? { background: "var(--accent-tint-strong)", color: "var(--text)" } : undefined}
                onClick={() => void rate(mine === rating ? null : rating)}
              >
                {RATING_LABEL[rating]}
              </button>
            ))}
            {others.map(([id, rating]) => (
              <span key={id} className="text-[0.75rem]" style={muted}>
                {(names[id] ?? "Partner").split(/\s+/)[0]}: {RATING_LABEL[rating].toLowerCase()}
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]" style={muted}>
          {apartment.url ? (
            <a href={apartment.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
              Open listing
            </a>
          ) : null}
          {drive ? (
            <a href={drive} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
              Check the drive in Maps
            </a>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-[0.75rem]" style={attention}>
            {error}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="block text-[0.75rem]" style={muted}>
        {label}
      </span>
      {children}
    </label>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <input className="field" inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

function AskField({ label, value, onChange }: { label: string; value: YesNoAsk; onChange: (value: YesNoAsk) => void }) {
  return (
    <Field label={label}>
      <select className="field" value={value} onChange={(event) => onChange(event.target.value as YesNoAsk)}>
        <option value="unknown">Not sure yet</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </Field>
  );
}

function draftFrom(input: ApartmentInput) {
  return {
    ...input,
    rent: centsText(input.rentCents),
    petRent: centsText(input.petRentCents),
    parking: centsText(input.parkingCents),
    utilities: centsText(input.utilitiesCents),
    toll: centsText(input.tollCents),
    bedsText: toText(input.beds),
    bathsText: toText(input.baths),
    sqftText: toText(input.sqft),
    minutes: toText(input.commuteMinutes),
    miles: toText(input.commuteMiles),
    tour: toLocalInput(input.tourAt),
  };
}

function inputFrom(draft: ReturnType<typeof draftFrom>): ApartmentInput {
  const sqft = toNumber(draft.sqftText);
  return {
    name: draft.name.trim() || draft.address.split(",")[0]!.trim(),
    address: draft.address,
    url: draft.url,
    rentCents: toCents(draft.rent),
    petRentCents: toCents(draft.petRent),
    parkingCents: toCents(draft.parking),
    utilitiesCents: toCents(draft.utilities),
    beds: toNumber(draft.bedsText),
    baths: toNumber(draft.bathsText),
    sqft: sqft === null ? null : Math.round(sqft),
    dogs: draft.dogs,
    office: draft.office,
    commuteMinutes: toNumber(draft.minutes),
    commuteMiles: toNumber(draft.miles),
    tollCents: toCents(draft.toll),
    tourAt: draft.tour ? new Date(draft.tour).toISOString() : null,
    status: draft.status,
    current: draft.current,
    notes: draft.notes,
  };
}

function ApartmentForm({ id, initial, onClose }: { id?: string; initial: ApartmentInput; onClose: () => void }) {
  const [draft, setDraft] = useState(() => draftFrom(initial));
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<typeof draft>) => setDraft((now) => ({ ...now, ...patch }));

  const finish = (work: () => ReturnType<typeof removeApartmentAction>) =>
    start(async () => {
      const result = await work();
      if (result.ok) onClose();
      else setError(result.error);
    });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        finish(() => saveApartmentAction(inputFrom(draft), id));
      }}
    >
      <Card padding="sm" className="space-y-4 py-4">
        {id ? null : (
          <Field label="Paste the listing and the form fills itself in">
            <textarea
              className="field"
              rows={3}
              value={pasted}
              placeholder="Listing text, or just the link"
              onChange={(event) => {
                setPasted(event.target.value);
                setDraft((now) => draftFrom({ ...inputFrom(now), ...parseListing(event.target.value) }));
              }}
            />
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <input className="field" value={draft.name} onChange={(event) => set({ name: event.target.value })} />
          </Field>
          <Field label="Address">
            <input className="field" value={draft.address} onChange={(event) => set({ address: event.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NumberField label="Rent $" value={draft.rent} onChange={(rent) => set({ rent })} />
          <NumberField label="Pet rent $" value={draft.petRent} onChange={(petRent) => set({ petRent })} />
          <NumberField label="Parking $" value={draft.parking} onChange={(parking) => set({ parking })} />
          <NumberField label="Utilities $" value={draft.utilities} onChange={(utilities) => set({ utilities })} />
          <NumberField label="Bedrooms" value={draft.bedsText} onChange={(bedsText) => set({ bedsText })} />
          <NumberField label="Bathrooms" value={draft.bathsText} onChange={(bathsText) => set({ bathsText })} />
          <NumberField label="Square feet" value={draft.sqftText} onChange={(sqftText) => set({ sqftText })} />
          <AskField label="Dogs allowed" value={draft.dogs} onChange={(dogs) => set({ dogs })} />
          <AskField label="Room for an office" value={draft.office} onChange={(office) => set({ office })} />
          <NumberField label="Rush-hour min, one way" value={draft.minutes} onChange={(minutes) => set({ minutes })} />
          <NumberField label="Miles, one way" value={draft.miles} onChange={(miles) => set({ miles })} />
          <NumberField label="Toll $ per workday" value={draft.toll} onChange={(toll) => set({ toll })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Listing link">
            <input className="field" type="url" value={draft.url} onChange={(event) => set({ url: event.target.value })} />
          </Field>
          <Field label="Where it stands">
            <select
              className="field"
              value={draft.status}
              onChange={(event) => set({ status: event.target.value as ApartmentStatus })}
            >
              {APARTMENT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABEL[status]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tour">
            <input
              className="field"
              type="datetime-local"
              value={draft.tour}
              onChange={(event) => set({ tour: event.target.value })}
            />
          </Field>
        </div>
        <Field label="Notes">
          <textarea className="field" rows={2} value={draft.notes} onChange={(event) => set({ notes: event.target.value })} />
        </Field>
        <Check label="This is where we live now" checked={draft.current} onChange={(value) => set({ current: value })} />
        <FormEnd error={error} pending={pending} onClose={onClose}>
          {id ? (
            <button
              type="button"
              className="btn-ghost ml-auto"
              disabled={pending}
              onClick={() => {
                if (confirm(`Remove ${initial.name} from the list?`)) finish(() => removeApartmentAction(id));
              }}
            >
              Remove
            </button>
          ) : null}
        </FormEnd>
      </Card>
    </form>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex min-h-[2.5rem] items-center gap-2 text-[0.875rem]" style={{ color: "var(--text)" }}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function FormEnd({
  error,
  pending,
  onClose,
  children,
}: {
  error: string | null;
  pending: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <>
      {error ? (
        <p role="alert" className="text-[0.75rem]" style={attention}>
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <button type="submit" className="btn-ink" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn-ghost" onClick={onClose}>
          Cancel
        </button>
        {children}
      </div>
    </>
  );
}

function PlanForm({ plan, onClose }: { plan: MovePlan; onClose: () => void }) {
  const [draft, setDraft] = useState({
    leaseEndsOn: plan.leaseEndsOn ?? "",
    notice: String(plan.noticeDays),
    max: centsText(plan.maxMonthlyCents),
    beds: toText(plan.minBeds),
    minutes: toText(plan.maxCommuteMinutes),
    needsDogs: plan.needsDogs,
    needsOffice: plan.needsOffice,
    workAddress: plan.workAddress,
    workdays: String(plan.workdaysPerMonth),
    perMile: String(plan.centsPerMile),
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<typeof draft>) => setDraft((now) => ({ ...now, ...patch }));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveMovePlanAction({
            leaseEndsOn: draft.leaseEndsOn || null,
            noticeDays: toNumber(draft.notice) ?? 30,
            maxMonthlyCents: toCents(draft.max),
            minBeds: toNumber(draft.beds),
            maxCommuteMinutes: toNumber(draft.minutes),
            needsDogs: draft.needsDogs,
            needsOffice: draft.needsOffice,
            workAddress: draft.workAddress,
            workdaysPerMonth: toNumber(draft.workdays) ?? plan.workdaysPerMonth,
            centsPerMile: toNumber(draft.perMile) ?? plan.centsPerMile,
          });
          if (result.ok) onClose();
          else setError(result.error);
        });
      }}
    >
      <Card padding="sm" className="space-y-4 py-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Lease ends">
            <input
              className="field"
              type="date"
              value={draft.leaseEndsOn}
              onChange={(event) => set({ leaseEndsOn: event.target.value })}
            />
          </Field>
          <NumberField label="Notice days (see lease)" value={draft.notice} onChange={(notice) => set({ notice })} />
          <NumberField label="Most a month, all in $" value={draft.max} onChange={(max) => set({ max })} />
          <NumberField label="Fewest bedrooms" value={draft.beds} onChange={(beds) => set({ beds })} />
          <NumberField label="Longest drive, min" value={draft.minutes} onChange={(minutes) => set({ minutes })} />
          <NumberField label="Workdays a month" value={draft.workdays} onChange={(workdays) => set({ workdays })} />
          <NumberField label="Gas, cents a mile" value={draft.perMile} onChange={(perMile) => set({ perMile })} />
        </div>
        <Field label="Work address, for the Maps link">
          <input className="field" value={draft.workAddress} onChange={(event) => set({ workAddress: event.target.value })} />
        </Field>
        <div className="space-y-1">
          <p className={sectionLabelClass} style={sectionLabelStyle}>
            Must-haves
          </p>
          <Check label="Dogs allowed" checked={draft.needsDogs} onChange={(needsDogs) => set({ needsDogs })} />
          <Check label="Room for an office" checked={draft.needsOffice} onChange={(needsOffice) => set({ needsOffice })} />
        </div>
        <FormEnd error={error} pending={pending} onClose={onClose} />
      </Card>
    </form>
  );
}
