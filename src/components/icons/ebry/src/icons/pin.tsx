import { createIcon } from "../create-icon"

/** Sematkan */
export const PinIcon = createIcon("PinIcon", () => (
  <>
    <path d="M8.4 3h7.2l-.8 6.2 3.2 3.2v1.6H6v-1.6l3.2-3.2z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 14.4v5.6" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PinIcon
