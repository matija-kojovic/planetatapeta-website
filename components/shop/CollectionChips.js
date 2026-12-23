import Link from "next/link";

/** A row of collection links. chips: [{ key, label, href, current }]. States: .chip in app/globals.css. */
export default function CollectionChips({ label, chips, className = "" }) {
  return (
    <nav aria-label={label} className={className}>
      <ul className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <li key={chip.key}>
            <Link href={chip.href} prefetch={false} aria-current={chip.current ? "page" : undefined} className="chip">
              {chip.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
