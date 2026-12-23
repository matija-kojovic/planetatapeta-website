import Link from "next/link";

const CHIP =
  "inline-flex whitespace-nowrap min-h-[2.625rem] items-center rounded-[var(--radius-control)] border border-edge px-4 text-[0.875rem] no-underline transition-colors hover:border-ink aria-[current=page]:border-ink aria-[current=page]:bg-ink aria-[current=page]:text-paper aria-[current=true]:border-ink aria-[current=true]:bg-ink aria-[current=true]:text-paper";

/** A row of filter links. chips: [{ key, label, href, current }]; onPick(event, chip) may handle the click. */
export default function CollectionChips({ label, chips, className = "", currentValue = "page", onPick }) {
  return (
    <nav aria-label={label} className={className}>
      <ul className="flex gap-2 max-sm:-mx-[var(--gutter)] max-sm:overflow-x-auto max-sm:px-[var(--gutter)] max-sm:pb-1 sm:flex-wrap">
        {chips.map((chip) => (
          <li key={chip.key} className="shrink-0">
            <Link href={chip.href} onClick={onPick ? (event) => onPick(event, chip) : undefined} prefetch={false} aria-current={chip.current ? currentValue : undefined} className={CHIP}>
              {chip.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
