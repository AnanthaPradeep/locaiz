import type { ReactNode } from "react";

export function PdpLayout({gallery, purchase, details}: {gallery:ReactNode; purchase:ReactNode; details:ReactNode}) {
  return <div className="pdp-layout">
    <div className="pdp-gallery" role="region" aria-label="Product images">{gallery}</div>
    <div className="pdp-information">
      {purchase}
      <div className="market-stack pdp-details-content" role="region" aria-label="Product details">{details}</div>
    </div>
  </div>;
}
