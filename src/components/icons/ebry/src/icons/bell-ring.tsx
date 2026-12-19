import { createIcon } from "../create-icon"

/** Notifikasi aktif */
export const BellRingIcon = createIcon("BellRingIcon", () => (
  <>
    <path d="M12 3.4a6 6 0 0 1 6 6v3H6v-3a6 6 0 0 1 6-6z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M6 11.6h12v1.9l1.4 2.2a1.3 1.3 0 0 1-1.1 2H5.7a1.3 1.3 0 0 1-1.1-2L6 13.5z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M9.5 19.4h5a2.5 2.5 0 0 1-5 0z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M3.6 8.6a8.8 8.8 0 0 1 2-4.2" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M20.4 8.6a8.8 8.8 0 0 0-2-4.2" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default BellRingIcon
