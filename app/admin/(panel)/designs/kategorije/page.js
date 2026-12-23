import Link from "next/link";
import CollectionsManager from "@/components/admin/CollectionsManager";
import { adminCategories, readOnlyReason } from "@/lib/admin-catalog";
import { syncStore } from "@/lib/store";
import { canWriteSupabase } from "@/lib/supabase";

export const metadata = { title: "Kolekcije i teme" };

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
      <h1 className="t-section mt-2">Kolekcije, teme i potkategorije</h1>
      <p className="t-small measure mt-3 text-ink-2">Glavna kolekcija ima svoju stranicu na sajtu. Tema grupiše motive unutar kolekcije (npr. Sport), a potkategorija je uži deo teme (npr. Fudbal). Kolekcija i tema se vide na sajtu kada imaju bar jedan aktivan motiv, a po nazivu potkategorije motivi mogu da se pretraže.</p>
      {problem ? <p className="notice notice-error mt-8">{problem}</p> : <CollectionsManager categories={adminCategories()} />}
    </div>
  );
}
