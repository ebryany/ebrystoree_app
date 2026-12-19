import { createIcon } from "../create-icon"

/** Perisai waspada */
export const ShieldAlertIcon = createIcon("ShieldAlertIcon", () => (
  <>
    <path d="M12 2.5l7.8 2.8a1.4 1.4 0 0 1 .9 1.3v4.9c0 4.9-3.2 8.7-8.1 10.1a2 2 0 0 1-1.2 0c-4.9-1.4-8.1-5.2-8.1-10.1V6.6a1.4 1.4 0 0 1 .9-1.3z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 8.4v4" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="12" cy="15.6" r="1.3" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ShieldAlertIcon
