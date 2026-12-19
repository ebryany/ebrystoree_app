import { createIcon } from "../create-icon"

/** Kisi */
export const LayoutGridIcon = createIcon("LayoutGridIcon", () => (
  <>
    <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="13" y="3.5" width="7.5" height="7.5" rx="2.2" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="3.5" y="13" width="7.5" height="7.5" rx="2.2" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="13" y="13" width="7.5" height="7.5" rx="2.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default LayoutGridIcon
