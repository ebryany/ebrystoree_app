import { createIcon } from "../create-icon"

/** Palu */
export const HammerIcon = createIcon("HammerIcon", () => (
  <>
    <rect x="3.4" y="4.6" width="12.4" height="5.2" rx="1.8" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M9.6 9.8l7.8 9.4" fill="none" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M14.6 4.6h2.8a2 2 0 0 1 2 2v1.4a2 2 0 0 1-2 2h-2.8z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
  </>
))

export default HammerIcon
