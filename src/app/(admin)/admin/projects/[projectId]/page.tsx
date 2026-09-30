import Link from "next/link";
import { notFound } from "next/navigation";
import { fmtDate, fmtDateTime, PageTitle, Tabs } from "@/components/admin/ui";
import { StatusBadge } from "@/components/status-badge";
import { audit } from "@/lib/admin/access";
import { loadRealScope } from "@/lib/admin/data";
import { requirePlatformAdmin } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { formatMoney, itemNumber } from "@/lib/format";

export const metadata = { title: "Admin · Project" };

/** Read-only support view of a customer project. Every visit is written to the audit log. */
export default async function AdminProject({ params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await requirePlatformAdmin();
  const { projectId } = await params;
  const { scope } = await loadRealScope();
  const project = scope.sales.find((s) => s.id === projectId);
  if (!project) notFound(); // sample projects aren't shown
  const company = scope.orgs.find((w) => w.id === project.workspace_id)!;
  await audit({ userId: ctx.userId, email: ctx.email ?? "" }, "view_project", "project", project.id, { name: project.name, company: company.name });
  const items = scope.items.filter((i) => i.sale_id === project.id).sort((a, b) => a.item_number - b.item_number);
  const photos = await (await getRepo()).listSalePhotos(project.id);
  const byItem = new Map<string, typeof photos>();
  for (const p of photos) byItem.set(p.item_id, [...(byItem.get(p.item_id) ?? []), p]);
  return (
    <div className="space-y-5">
      <Tabs current="/admin/projects" />
      <Link href="/admin/projects" className="text-sm text-stone-600 hover:underline">
        ← Projects
      </Link>
      <PageTitle
        title={project.name}
        description={
          <>
            <Link href={`/admin/businesses/${company.id}`} className="text-brand-700 hover:underline">
              {company.name}
            </Link>{" "}
            · created {fmtDate(project.created_at)} · updated {fmtDateTime(project.updated_at)} · {items.length} items. Read-only; this visit is recorded in the audit log.
          </>
        }
      />
      {items.length ? (
        <ul className="grid gap-3 md:grid-cols-2" data-testid="admin-project-items">
          {items.map((i) => {
            const pics = (byItem.get(i.id) ?? []).sort((a, b) => a.position - b.position);
            return (
              <li key={i.id} className="rounded-xl border border-stone-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-medium text-stone-900">
                    <span className="font-mono text-stone-500">#{itemNumber(i.item_number)}</span> {i.title ?? i.quick_label ?? "Untitled item"}
                  </p>
                  <StatusBadge status={i.status} />
                </div>
                {pics.length ? (
                  <div className="mt-2 flex gap-1.5 overflow-x-auto">
                    {pics.map((p) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={p.id} src={`/api/admin/photos/${p.id}?size=thumb`} alt="" loading="lazy" className="size-16 shrink-0 rounded-md bg-stone-100 object-cover" />
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-stone-500">No photos</p>
                )}
                {i.description ? <p className="mt-2 text-sm text-stone-700">{i.description}</p> : null}
                <dl className="mt-2 grid grid-cols-2 gap-1 text-xs text-stone-600">
                  <dt>AI suggestion</dt>
                  <dd className="tabular-nums">{i.suggested_tag_price != null ? formatMoney(i.suggested_tag_price) : "None"}</dd>
                  <dt>Approved price</dt>
                  <dd className="tabular-nums">{i.approved_price != null && i.status === "approved" ? formatMoney(i.approved_price) : "Not approved"}</dd>
                  {i.status === "error" && i.ai_error ? (
                    <>
                      <dt>Last error</dt>
                      <dd>{i.ai_error}</dd>
                    </>
                  ) : null}
                </dl>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-stone-300 bg-white px-4 py-8 text-center text-sm text-stone-500">No items in this project yet.</p>
      )}
    </div>
  );
}
