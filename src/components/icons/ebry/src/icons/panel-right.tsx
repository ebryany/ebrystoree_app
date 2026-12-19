import { createIcon } from "../create-icon"

/** Panel kanan */
export const PanelRightIcon = createIcon("PanelRightIcon", () => (
  <>
    <rect x="3" y="4" width="18" height="16" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M18 4h-3.4v16H18a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PanelRightIcon
