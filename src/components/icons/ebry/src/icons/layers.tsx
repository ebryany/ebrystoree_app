import { createIcon } from "../create-icon"

/** Lapisan */
export const LayersIcon = createIcon("LayersIcon", () => (
  <>
    <path d="M3 11.6l9 4.5 9-4.5v2.6l-9 4.5-9-4.5z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 2.8l9 4.5-9 4.5-9-4.5z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M3.8 16.8L12 20.8l8.2-4" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default LayersIcon
