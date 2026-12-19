import { createIcon } from "../create-icon"

/** Tambah produk */
export const PackagePlusIcon = createIcon("PackagePlusIcon", () => (
  <>
    <rect x="3" y="7.2" width="18" height="13.8" rx="2.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M5.4 3h13.2a1.8 1.8 0 0 1 1.66 1.1l1.24 3.1a1 1 0 0 1-.93 1.35H3.43A1 1 0 0 1 2.5 7.2l1.24-3.1A1.8 1.8 0 0 1 5.4 3z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M12 11.6v6" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M9 14.6h6" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PackagePlusIcon
