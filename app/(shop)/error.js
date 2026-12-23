"use client";

import { useEffect } from "react";

/** Shown when a page cannot be built, for example while the database does not answer. */
export default function ShopError({ error, retry }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="page py-20">
      <h1 className="t-section">Stranica trenutno ne može da se učita</h1>
      <p className="t-lead measure mt-5 text-ink-2">Pokušajte ponovo za koji minut. Proizvodi u korpi ostaju sačuvani.</p>
      <button type="button" className="btn btn-primary mt-8" onClick={() => retry()}>
        Pokušaj ponovo
      </button>
    </div>
  );
}
