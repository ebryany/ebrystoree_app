import { createIcon } from "../create-icon"

/** Kartu */
export const CreditCardIcon = createIcon("CreditCardIcon", () => (
  <>
    <rect x="2.5" y="5" width="19" height="14" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="2.5" y="8.8" width="19" height="2.8" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="5.6" y="14.6" width="5" height="2" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CreditCardIcon
