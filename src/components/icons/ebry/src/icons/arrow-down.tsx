import { createIcon } from "../create-icon"

/** Panah bawah */
export const ArrowDownIcon = createIcon("ArrowDownIcon", () => (
  <>
    <path d="M12 5v14" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M6.6 13.6L12 19l5.4-5.4" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ArrowDownIcon
