import { formatRSD } from "@/lib/format";

/** Products, installations and the total, from priceSummary() in lib/order-summary.js. */
export default function PriceSummary({ summary, children }) {
  return (
    <>
      <dl className="tabular mt-3.5">
        {children}
        {summary.rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-4 py-1 text-[0.875rem] text-ink-2">
            <dt>
              {row.label}
              {row.detail ? <small className="block text-[0.78125rem]">{row.detail}</small> : null}
            </dt>
            <dd className="shrink-0 text-ink">{formatRSD(row.amount)}</dd>
          </div>
        ))}
        <div className="mt-3 flex items-baseline justify-between gap-4 border-t border-line pt-3.5">
          <dt className="t-label">{summary.totalLabel}</dt>
          <dd className="text-right">
            <span className="block whitespace-nowrap font-display text-[1.875rem] leading-none lg:text-[2.25rem]">{formatRSD(summary.total)}</span>
            {summary.totalSuffix ? <span className="mt-1.5 block text-[0.84375rem] font-medium">{summary.totalSuffix}</span> : null}
          </dd>
        </div>
      </dl>
      {summary.travelNote ? <p className="mt-2.5 text-[0.8125rem] text-ink-2">{summary.travelNote}</p> : null}
    </>
  );
}
