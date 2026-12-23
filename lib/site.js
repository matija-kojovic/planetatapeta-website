// Site-wide constants used for metadata, canonical URLs and structured data.
export const SITE_NAME = "PLANETATAPETA";

/** Open Graph fields shared by every page. A page's own openGraph replaces the root one, so it spreads these. */
export const OPEN_GRAPH = { type: "website", locale: "sr_RS", siteName: SITE_NAME };

const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;

/**
 * Public origin, e.g. https://planetatapeta.rs. NEXT_PUBLIC_SITE_URL wins; without it,
 * Vercel's production domain is used so the sitemap never points to localhost.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || (vercelDomain ? `https://${vercelDomain}` : "http://localhost:3000")
).replace(/\/$/, "");

export const absoluteUrl = (path = "/") => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;

/** Digits-only phone for tel:, Viber and WhatsApp links. */
export const phoneDigits = (phone) => String(phone || "").replace(/[^\d]/g, "");

/** "https://www.instagram.com/planetatapeta/" → "@planetatapeta" */
export function instagramHandle(url) {
  try {
    const name = new URL(url).pathname.split("/").filter(Boolean)[0];
    return name ? `@${name}` : "Instagram";
  } catch {
    return "Instagram";
  }
}
