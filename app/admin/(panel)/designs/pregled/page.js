import { notFound, redirect } from "next/navigation";
import { CartProvider } from "@/components/CartProvider";
import StickerConfigurator from "@/components/configurators/StickerConfigurator";
import WallConfigurator from "@/components/configurators/WallConfigurator";
import { getAdmin, nextCookieStore } from "@/lib/auth";
import { getAdminDesign } from "@/lib/designs-admin";
import { syncStore } from "@/lib/store";

export const metadata = { title: "Pregled motiva" };

// The product page of any design, also an inactive one, for the signed-in admin
// only. It lives under /admin: the public address has no parameter for this.
export default async function AdminDesignPreview({ searchParams }) {
  // Checked here as well: a layout does not run again when the browser moves between admin pages.
  if (!(await getAdmin(await nextCookieStore()))) redirect("/admin/login");
  await syncStore({ fresh: true });
  const design = await getAdminDesign((await searchParams).id);
  if (!design) notFound();

  const Configurator = design.category === "zidni-stikeri" ? StickerConfigurator : WallConfigurator;
  const intro = (
    <div>
      <p className="notice notice-quiet">
        Pregled za administratora. {design.active ? "Motiv je aktivan." : "Motiv nije aktivan i kupci ga ne vide."}
        {design.image_status === "problem" ? ` Slika nije spremna: ${design.image_note}` : ""}
      </p>
      <h1 className="t-section mt-5">{design.name}</h1>
    </div>
  );
  const shown = { id: design.id, name: design.name, src: design.src, width: design.width, height: design.height, color: design.color, recolorable: design.recolorable, category: design.category };
  return (
    <CartProvider>
      <Configurator category={design.category} design={shown} href="" intro={intro} preview />
    </CartProvider>
  );
}
