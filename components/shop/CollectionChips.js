import Link from "next/link";

/** A row of collection links. chips: [{ key, label, href, current }]. States: .chip in app/globals.css. */
export default function CollectionChips({ label, chips, className = "" }) {
  return (
    <nav aria-label={label} className={className}>
      {/* On phones the row scrolls sideways; the padding leaves room for the focus ring. */}
      <ul className="flex gap-2 max-sm:-mx-[var(--gutter)] max-sm:-my-1.5 max-sm:overflow-x-auto max-sm:px-[var(--gutter)] max-sm:py-1.5 sm:flex-wrap">
        {chips.map((chip) => (
          <li key={chip.key} className="shrink-0">
            <Link href={chip.href} prefetch={false} aria-current={chip.current ? "page" : undefined} className="chip">
              {chip.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
