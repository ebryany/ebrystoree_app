import { createIcon } from "../create-icon"

/** Panah atas */
export const ArrowUpIcon = createIcon("ArrowUpIcon", () => (
  <>
    <path d="M12 19V5" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M6.6 10.4L12 5l5.4 5.4" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ArrowUpIcon
