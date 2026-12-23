import NotFoundContent, { notFoundMetadata } from "@/components/shop/NotFoundContent";
import SiteChrome from "@/components/shop/SiteChrome";

export const metadata = notFoundMetadata;

/** 404 for addresses that match no route. They render outside the (shop) layout, so the frame is added here. */
export default function NotFound() {
  return (
    <SiteChrome>
      <NotFoundContent />
    </SiteChrome>
  );
}
