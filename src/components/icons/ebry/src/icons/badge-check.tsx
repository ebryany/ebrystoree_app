import { createIcon } from "../create-icon"

/** Terverifikasi */
export const BadgeCheckIcon = createIcon("BadgeCheckIcon", () => (
  <>
    <rect x="3" y="3" width="18" height="18" rx="7" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M8 12.2l2.8 2.8 5.2-5.6" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default BadgeCheckIcon
