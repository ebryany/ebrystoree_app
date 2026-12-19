import { createIcon } from "../create-icon"

/** Uang */
export const BanknoteIcon = createIcon("BanknoteIcon", () => (
  <>
    <rect x="2.5" y="6" width="19" height="12" rx="2.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="12" cy="12" r="2.9" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="6.2" cy="12" r="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="17.8" cy="12" r="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default BanknoteIcon
