import { createIcon } from "../create-icon"

/** Panah kiri */
export const ArrowLeftIcon = createIcon("ArrowLeftIcon", () => (
  <>
    <path d="M19 12H5" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M10.4 6.6L5 12l5.4 5.4" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ArrowLeftIcon
