import { createIcon } from "../create-icon"

/** Dunia */
export const GlobeIcon = createIcon("GlobeIcon", () => (
  <>
    <circle cx="12" cy="12" r="10" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M3.4 12h17.2" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M12 3.6c2.2 2.2 3.4 5.2 3.4 8.4s-1.2 6.2-3.4 8.4c-2.2-2.2-3.4-5.2-3.4-8.4S9.8 5.8 12 3.6z" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default GlobeIcon
