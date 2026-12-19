import { createIcon } from "../create-icon"

/** Penghargaan */
export const AwardIcon = createIcon("AwardIcon", () => (
  <>
    <circle cx="12" cy="9.4" r="6.8" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="12" cy="9.4" r="2.6" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M8.4 14.6L7 21.4l5-2.6 5 2.6-1.4-6.8z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default AwardIcon
