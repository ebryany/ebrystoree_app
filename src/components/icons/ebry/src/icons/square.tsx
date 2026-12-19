import { createIcon } from "../create-icon"

/** Kotak */
export const SquareIcon = createIcon("SquareIcon", () => (
  <>
    <rect x="4" y="4" width="16" height="16" rx="3.2" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="8" y="8" width="8" height="8" rx="1.6" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default SquareIcon
