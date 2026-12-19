import { createIcon } from "../create-icon"

/** Ponsel */
export const SmartphoneIcon = createIcon("SmartphoneIcon", () => (
  <>
    <rect x="6" y="2.5" width="12" height="19" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="9.6" y="4.6" width="4.8" height="1.4" rx="0.7" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="10" y="18.6" width="4" height="1.4" rx="0.7" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default SmartphoneIcon
