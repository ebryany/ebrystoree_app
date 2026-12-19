import { createIcon } from "../create-icon"

/** Tumpukan produk */
export const BoxesIcon = createIcon("BoxesIcon", () => (
  <>
    <rect x="2.5" y="12.5" width="8.5" height="8.5" rx="2" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="13" y="12.5" width="8.5" height="8.5" rx="2" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="7.7" y="3" width="8.6" height="8.6" rx="2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default BoxesIcon
