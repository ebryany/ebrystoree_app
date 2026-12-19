import { createIcon } from "../create-icon"

/** Panah kanan */
export const ArrowRightIcon = createIcon("ArrowRightIcon", () => (
  <>
    <path d="M5 12h14" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M13.6 6.6L19 12l-5.4 5.4" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ArrowRightIcon
