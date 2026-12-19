import { PageHeader } from "@/components/ui";
import { notFound } from "next/navigation";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { getPerson } from "@/lib/services/rolodex";
import { EditPersonForm } from "./_edit-form";

export const dynamic = "force-dynamic";

export default async function EditPersonPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  try {
  } catch {
    // degrade gracefully
  }

  const { id } = await params;
  const userId = await resolveActiveUserId();
  const person = await getPerson(userId, id).catch(() => null);
  if (!person) notFound();

  return (
    <div className="space-y-6">
      <PageHeader title="Edit contact" backHref={`/app/rolodex/${id}`} backLabel={person.displayName} />

      <EditPersonForm id={id} person={person} />
    </div>
  );
}
