import Image from "next/image";

// What the admin should know about a design, in three separate parts: how it was
// described, whether its picture works on the site, and rights.

const GROUPS = [
  { title: "Prava i sadržaj", types: ["rights", "content"], empty: "Nema zabeleženih upozorenja. To nije potvrda prava." },
  { title: "Slika i boja (za prikaz na sajtu)", types: ["quality", "technical"], empty: "Bez primedbi na sliku za sajt. To nije potvrda kvaliteta za štampu." },
  { title: "Opis i klasifikacija", types: ["description", "duplicate"], empty: "Bez primedbi." },
];

export const WARNING_LABELS = { rights: "prava", content: "sadržaj", quality: "kvalitet slike", technical: "priprema slike", description: "opis", duplicate: "moguć duplikat" };

export const hasWarnings = (design) => design.image_status === "problem" || (design.source?.warnings || []).length > 0;

/** "prava · kvalitet slike" */
export const warningSummary = (design) =>
  [...new Set([...(design.image_status === "problem" ? ["slika nije spremna"] : []), ...(design.source?.warnings || []).map((w) => WARNING_LABELS[w.type] || w.type)])].join(" · ");

export default function DesignWarnings({ design }) {
  const warnings = design.source?.warnings || [];
  const similar = design.source?.similar || [];
  return (
    <div className="grid gap-4 text-[0.875rem]">
      {GROUPS.map((group) => {
        const own = warnings.filter((w) => group.types.includes(w.type)).map((w) => w.text);
        const texts = group.types.includes("technical") && design.image_status === "problem" ? [`Nije spremna za prikaz: ${design.image_note || "proverite sliku."}`, ...own] : own;
        return (
          <div key={group.title}>
            <p className="font-semibold">{group.title}</p>
            {texts.length ? (
              <ul className="list-disc pl-5 text-error">
                {texts.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-2">{group.empty}</p>
            )}
          </div>
        );
      })}
      {similar.length ? <p className="text-ink-2">Slični motivi: {similar.map((s) => `${s.id}${s.odnos ? ` (${s.odnos})` : ""}`).join(", ")}. Možete ih naći pretragom po oznaci.</p> : null}
      {design.source ? (
        <p className="break-all text-ink-2">
          Izvor: {design.source.id}, {design.source.path}
          {design.source.imageReplacedAt ? " (slika je u međuvremenu zamenjena)" : ""}
        </p>
      ) : null}
    </div>
  );
}

/** The design as customers see it in lists. */
export function DesignThumb({ design, sizes = "160px", className = "" }) {
  const src = design.thumb || design.src;
  return <Image src={src} alt={design.alt || design.name} width={design.width} height={design.height} sizes={sizes} unoptimized={Boolean(design.thumb)} className={`h-full w-full object-contain ${className}`} />;
}
