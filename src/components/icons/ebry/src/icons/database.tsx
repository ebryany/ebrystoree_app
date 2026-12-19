import { createIcon } from "../create-icon"

/** Basis data */
export const DatabaseIcon = createIcon("DatabaseIcon", () => (
  <>
    <path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <ellipse cx="12" cy="6" rx="7.5" ry="3" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M4.8 12.2c0 1.5 3.2 2.8 7.2 2.8s7.2-1.3 7.2-2.8" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default DatabaseIcon
