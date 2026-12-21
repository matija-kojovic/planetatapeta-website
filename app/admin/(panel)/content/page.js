import ContentForm from "@/components/admin/ContentForm";
import { getContent } from "@/lib/db";
import { syncStore } from "@/lib/store";

export const metadata = { title: "Sadržaj sajta" };

export default async function AdminContentPage() {
  await syncStore({ fresh: true });
  return (
    <div className="max-w-3xl">
      <h1 className="t-section">Sadržaj sajta</h1>
      <p className="measure mt-3 text-ink-2">Tekstovi i kontakt podaci koje možete menjati bez programera. Cene i opisi proizvoda deo su koda sajta.</p>
      <ContentForm initialContent={getContent()} />
    </div>
  );
}
