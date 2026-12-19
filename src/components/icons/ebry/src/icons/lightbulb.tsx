import { createIcon } from "../create-icon"

/** Ide */
export const LightbulbIcon = createIcon("LightbulbIcon", () => (
  <>
    <circle cx="12" cy="9.4" r="7" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="9" y="17.6" width="6" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="10" y="20.2" width="4" height="1.8" rx="0.9" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M10.2 11.4l1.8-1.8 1.8 1.8" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default LightbulbIcon
