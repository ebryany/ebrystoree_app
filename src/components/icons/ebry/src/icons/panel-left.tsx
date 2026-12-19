import { createIcon } from "../create-icon"

/** Panel kiri */
export const PanelLeftIcon = createIcon("PanelLeftIcon", () => (
  <>
    <rect x="3" y="4" width="18" height="16" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M6 4h3.4v16H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PanelLeftIcon
