import Link from "next/link";
import CollectionsManager from "@/components/admin/CollectionsManager";
import { adminCategories, readOnlyReason } from "@/lib/admin-catalog";
import { syncStore } from "@/lib/store";
import { canWriteSupabase } from "@/lib/supabase";

export const metadata = { title: "Kategorije dizajna" };

export default async function AdminCollectionsPage() {
  const { source } = await syncStore({ fresh: true });
  const problem = readOnlyReason(source, canWriteSupabase());
  return (
    <div className="max-w-4xl">
      <p>
        <Link href="/admin/designs" className="link">
          Dizajni
        </Link>
      </p>
      <h1 className="t-section mt-2">Kategorije i potkategorije</h1>
      <p className="t-small measure mt-3 text-ink-2">Kategorija se vidi na sajtu kada ima bar jedan aktivan motiv.</p>
      {problem ? <p className="notice notice-error mt-8">{problem}</p> : <CollectionsManager categories={adminCategories()} />}
    </div>
  );
}
