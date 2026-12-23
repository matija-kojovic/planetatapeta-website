import { absoluteUrl } from "@/lib/site";

export default function robots() {
  return {
    // /cart and /checkout are noindex; crawlers must be able to open them to see that.
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api/"] }],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
