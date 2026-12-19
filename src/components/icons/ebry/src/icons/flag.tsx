import { createIcon } from "../create-icon"

/** Bendera */
export const FlagIcon = createIcon("FlagIcon", () => (
  <>
    <path d="M5.5 4.4h11.6a1 1 0 0 1 .8 1.6l-1.9 2.6 1.9 2.6a1 1 0 0 1-.8 1.6H5.5z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M5.5 3.8v16.4" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default FlagIcon
