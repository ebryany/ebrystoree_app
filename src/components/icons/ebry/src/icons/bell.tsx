import { createIcon } from "../create-icon"

/** Notifikasi */
export const BellIcon = createIcon("BellIcon", () => (
  <>
    <path d="M12 2.8a6.4 6.4 0 0 1 6.4 6.4v3.1H5.6V9.2A6.4 6.4 0 0 1 12 2.8z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M5.6 11.4h12.8v2l1.5 2.4a1.4 1.4 0 0 1-1.2 2.1H5.3a1.4 1.4 0 0 1-1.2-2.1l1.5-2.4z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M9.3 19.2h5.4a2.7 2.7 0 0 1-5.4 0z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default BellIcon
