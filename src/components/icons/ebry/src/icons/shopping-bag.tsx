import { createIcon } from "../create-icon"

/** Tas belanja */
export const ShoppingBagIcon = createIcon("ShoppingBagIcon", () => (
  <>
    <path d="M5.2 7.5h13.6a1.2 1.2 0 0 1 1.2 1.1l.9 10.4a2.5 2.5 0 0 1-2.5 2.7H5.6A2.5 2.5 0 0 1 3.1 19l.9-10.4a1.2 1.2 0 0 1 1.2-1.1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M8.6 10V6.9a3.4 3.4 0 0 1 6.8 0V10" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ShoppingBagIcon
