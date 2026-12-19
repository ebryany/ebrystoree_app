import { createIcon } from "../create-icon"

/** Mikrofon */
export const MicIcon = createIcon("MicIcon", () => (
  <>
    <rect x="8.4" y="2.6" width="7.2" height="12" rx="3.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M5.4 11.6a6.6 6.6 0 0 0 13.2 0" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M12 18.6v1.8" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default MicIcon
