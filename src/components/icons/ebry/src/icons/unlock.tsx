import { createIcon } from "../create-icon"

/** Buka kunci */
export const UnlockIcon = createIcon("UnlockIcon", () => (
  <>
    <rect x="4.5" y="10.5" width="15" height="11" rx="3.2" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M8 10.5V7.6a4 4 0 0 1 7.6-1.7" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="12" cy="15.6" r="1.7" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default UnlockIcon
