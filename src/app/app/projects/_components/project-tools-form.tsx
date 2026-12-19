"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TOOL_KINDS, TOOL_LABELS, type ProjectLinksMeta, type ToolKind } from "@/lib/project-tools";
import { saveProjectToolLinksAction } from "../tools-actions";

const PLACEHOLDERS: Record<ToolKind, string> = {
  github: "owner/repo",
  linear: "https://linear.app/team/KEY/active",
  vercel: "team/project",
  slack: "https://yourteam.slack.com/archives/C0123",
  notion: "https://www.notion.so/…",
};

export function ProjectToolsForm({
  projectId,
  meta,
  startOpen,
}: {
  projectId: string;
  meta: ProjectLinksMeta;
  startOpen: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState<ProjectLinksMeta>(meta);
  const [errors, setErrors] = useState<Partial<Record<ToolKind, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    const result = await saveProjectToolLinksAction({ projectId, ...values });
    setSaving(false);
    if (result.ok) {
      setErrors({});
      setSaved(true);
      router.refresh();
    } else {
      setErrors(result.errors ?? {});
      setError(result.error ?? null);
    }
  }

  return (
    <details open={startOpen || undefined} className="group">
      <summary
        className="cursor-pointer list-none text-[0.8125rem] font-medium hover:underline"
        style={{ color: "var(--text-muted)" }}
      >
        {startOpen ? "Link tools" : "Edit links"}
      </summary>
      <form onSubmit={save} className="mt-2 space-y-2" data-testid="project-tools-form">
        {TOOL_KINDS.map((kind) => (
          <div key={kind} className="space-y-1">
            <label
              htmlFor={`tool-${kind}-input`}
              className="block text-[0.75rem] font-medium"
              style={{ color: "var(--text-muted)" }}
            >
              {TOOL_LABELS[kind]}
            </label>
            <input
              id={`tool-${kind}-input`}
              name={kind}
              className="field"
              placeholder={PLACEHOLDERS[kind]}
              maxLength={500}
              value={values[kind] ?? ""}
              onChange={(e) => setValues((prev) => ({ ...prev, [kind]: e.target.value }))}
              autoComplete="off"
              spellCheck={false}
            />
            {errors[kind] ? (
              <p className="text-[0.75rem]" style={{ color: "var(--accent-strong)" }}>
                {errors[kind]}
              </p>
            ) : null}
          </div>
        ))}
        {error ? (
          <p className="text-[0.75rem]" style={{ color: "var(--accent-strong)" }}>
            {error}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <button type="submit" className="btn-ink" disabled={saving}>
            {saving ? "Saving…" : "Save links"}
          </button>
          {saved ? (
            <span className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              Saved
            </span>
          ) : null}
        </div>
      </form>
    </details>
  );
}
