const isDev = process.env.NODE_ENV !== "production";

// Designs uploaded in the admin are served from Supabase Storage.
const supabaseOrigin = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : "";

// Next.js needs inline scripts for hydration; 'unsafe-eval' and websockets only in development.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${supabaseOrigin ? ` ${supabaseOrigin}` : ""}`,
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

// Old URLs keep working: categories moved from /category/{id} to /{slug}.
const legacyCategories = {
  tapete: "tapete",
  zidni_stikeri: "zidni-stikeri",
  izrada_nalepnica: "izrada-nalepnica",
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    // Any local image, with or without the ?v= content version the catalog adds to design images.
    localPatterns: [{ pathname: "/**" }],
    // Only our own Supabase project, and only the folders the admin uploads to (lib/designs-admin.js, app/api/upload).
    remotePatterns: ["designs", "products"].map((folder) => ({
      protocol: "https",
      hostname: "krpzvqwwujuwxilnland.supabase.co",
      port: "",
      pathname: `/storage/v1/object/public/images/${folder}/**`,
      search: "",
    })),
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [
      ...Object.entries(legacyCategories).flatMap(([oldId, slug]) => [
        { source: `/category/${oldId}`, destination: `/${slug}`, permanent: true },
        { source: `/category/${oldId}/:collection`, destination: `/${slug}/:collection`, permanent: true },
      ]),
      { source: "/category/:rest*", destination: "/", permanent: true },
      // Slike na platnu and na pleksiglasu are no longer sold.
      { source: "/slike-na-platnu/:rest*", destination: "/", permanent: true },
      { source: "/slike-na-pleksiglasu/:rest*", destination: "/", permanent: true },
      { source: "/privacy", destination: "/politika-privatnosti", permanent: true },
      { source: "/terms", destination: "/uslovi-koriscenja", permanent: true },
    ];
  },
};

export default nextConfig;
