// A main collection has themes, and a theme may have subcategories. A design (and the
// admin filter) keeps one slug, the narrowest: these split it for the two fields.

export const themesOf = (collection) => (collection?.subcollections || []).filter((s) => !s.parent);

export const subsOf = (collection, theme) => (theme ? (collection?.subcollections || []).filter((s) => s.parent === theme) : []);

/** { theme, sub } as slugs; "" when there is none. */
export function splitTheme(collection, slug) {
  const found = collection?.subcollections.find((s) => s.slug === slug);
  return { theme: found ? found.parent || found.slug : "", sub: found?.parent ? found.slug : "" };
}

/** Labels from the theme down: ["Sport", "Fudbal"]. */
export function themeLabels(collection, slug) {
  const { theme, sub } = splitTheme(collection, slug);
  return [theme, sub].filter(Boolean).map((s) => collection.subcollections.find((x) => x.slug === s).label);
}
