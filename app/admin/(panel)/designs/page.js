import DesignsManager from "@/components/admin/DesignsManager";
import { adminCategories, readOnlyReason } from "@/lib/admin-catalog";
import { listAdminDesigns, readAdminFilter } from "@/lib/designs-admin";
import { PAGE_SIZE } from "@/lib/search";
import { syncStore } from "@/lib/store";
import { canWriteSupabase } from "@/lib/supabase";

export const metadata = { title: "Dizajni" };

export default async function AdminDesignsPage({ searchParams }) {
  const { source } = await syncStore({ fresh: true });
  const problem = readOnlyReason(source, canWriteSupabase());
  const filter = readAdminFilter(await searchParams);
  return (
    <div className="max-w-6xl">
      <h1 className="t-section">Dizajni</h1>
      <p className="t-small measure mt-3 text-ink-2">Na sajtu se vide samo aktivni motivi. Izmene važe odmah posle čuvanja.</p>
      {problem ? (
        <p className="notice notice-error mt-8">{problem}</p>
      ) : (
        <DesignsManager categories={adminCategories()} filter={filter} result={await listAdminDesigns(filter)} pageSize={PAGE_SIZE} />
      )}
    </div>
  );
}
