import { createIcon } from "../create-icon"

/** Waspada */
export const AlertTriangleIcon = createIcon("AlertTriangleIcon", () => (
  <>
    <path d="M10.2 3.8a2.1 2.1 0 0 1 3.6 0l8 13.9A2.1 2.1 0 0 1 20 20.8H4a2.1 2.1 0 0 1-1.8-3.1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 9.4v4.6" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="12" cy="17.2" r="1.3" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default AlertTriangleIcon
