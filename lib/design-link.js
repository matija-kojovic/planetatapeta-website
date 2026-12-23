// Addresses and pictures of designs. Small and free of catalogue data, so browser components can use it.

/** Public URL of a design's page. The path is stored with the design and does not follow its name or collection. */
export const designHref = (design) => `/${design.path}`;

export const collectionHref = (category, collection) => `/${category}/${collection}`;

/** Images in Supabase Storage (and local uploads) are already prepared for the web: they are served as they are. */
export const isPrepared = (src) => typeof src === "string" && (src.startsWith("/uploads/") || src.includes("/storage/v1/object/public/"));
