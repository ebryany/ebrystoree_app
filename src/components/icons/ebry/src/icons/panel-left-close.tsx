import { createIcon } from "../create-icon"

/** Tutup panel kiri */
export const PanelLeftCloseIcon = createIcon("PanelLeftCloseIcon", () => (
  <>
    <rect x="3" y="4" width="18" height="16" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M6 4h3.4v16H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M16.6 9.6L14.2 12l2.4 2.4" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PanelLeftCloseIcon
