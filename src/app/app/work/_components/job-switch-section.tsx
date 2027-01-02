import Link from "@/components/app-link";
import { Card } from "@/components/ui";
import { jobSwitchLine, type JobSwitch } from "@/lib/job-switch";
import { clearJobSwitchAction, setJobSwitchAction } from "../actions";
import { Disclosure, FieldLabel } from "./ui";
import { WorkForm } from "./work-form";

/** The foot of the Work page: a new job on its dates, and the way back to an old one. */
export function JobSwitchSection({
  current,
  change,
  others,
}: {
  current: string;
  /** A switch still to come, or null. */
  change: JobSwitch | null;
  others: Array<{ name: string; href: string }>;
}) {
  return (
    <div className="space-y-3">
      {change ? (
        <Card>
          <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            Next up: {change.to}
          </p>
          <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {jobSwitchLine(change)} Nothing changes before then, and {change.from} stays here to look back at.
          </p>
        </Card>
      ) : null}
      <Disclosure summary={change ? "Change the dates" : "Changing jobs?"}>
        <WorkForm action={setJobSwitchAction} submitLabel="Save dates">
          <input type="hidden" name="from" value={change?.from ?? current} />
          <label className="block">
            <FieldLabel>New job</FieldLabel>
            <input name="to" required maxLength={60} defaultValue={change?.to} className="field w-full" />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <FieldLabel>Last day at {change?.from ?? current}</FieldLabel>
              <input name="lastDay" type="date" required defaultValue={change?.lastDay} className="field w-full" />
            </label>
            <label className="block">
              <FieldLabel>First day at the new job</FieldLabel>
              <input name="startDay" type="date" required defaultValue={change?.startDay} className="field w-full" />
            </label>
          </div>
        </WorkForm>
        {change ? (
          <form action={clearJobSwitchAction} className="mt-2">
            <button type="submit" className="btn-ghost px-2.5 py-1 text-[0.75rem] font-medium">
              Call it off
            </button>
          </form>
        ) : null}
      </Disclosure>
      {others.map((job) => (
        <Link
          key={job.href}
          href={job.href}
          className="block text-[0.75rem] font-medium underline"
          style={{ color: "var(--text-muted)" }}
        >
          Go to {job.name}
        </Link>
      ))}
    </div>
  );
}
