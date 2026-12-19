import { createIcon } from "../create-icon"

/** Panah kanan atas */
export const ArrowUpRightIcon = createIcon("ArrowUpRightIcon", () => (
  <>
    <path d="M7 17L17 7" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M8.8 7H17v8.2" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ArrowUpRightIcon
