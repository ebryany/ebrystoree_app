import { createIcon } from "../create-icon"

/** Keranjang */
export const ShoppingCartIcon = createIcon("ShoppingCartIcon", () => (
  <>
    <path d="M6 7h14.2a1 1 0 0 1 1 1.25l-1.6 6.4a1.8 1.8 0 0 1-1.75 1.35H8.7a1.8 1.8 0 0 1-1.75-1.4z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M3.4 4.2h1.8a1 1 0 0 1 1 .8l2.2 10.6" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="9.4" cy="19.4" r="1.6" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="17.2" cy="19.4" r="1.6" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ShoppingCartIcon
