import { createIcon } from "../create-icon"

/** Produk Digital */
export const PackageIcon = createIcon("PackageIcon", () => (
  <>
    <rect x="3" y="7.2" width="18" height="13.8" rx="2.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M5.4 3h13.2a1.8 1.8 0 0 1 1.66 1.1l1.24 3.1a1 1 0 0 1-.93 1.35H3.43A1 1 0 0 1 2.5 7.2l1.24-3.1A1.8 1.8 0 0 1 5.4 3z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="10.6" y="7.5" width="2.8" height="6.4" rx="1.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PackageIcon
