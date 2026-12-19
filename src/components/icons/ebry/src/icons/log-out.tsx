import { createIcon } from "../create-icon"

/** Keluar */
export const LogOutIcon = createIcon("LogOutIcon", () => (
  <>
    <rect x="3" y="3" width="11" height="18" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M10.6 12H20" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M17 8.8l3.2 3.2-3.2 3.2" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default LogOutIcon
