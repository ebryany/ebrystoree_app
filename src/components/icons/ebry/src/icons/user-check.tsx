import { createIcon } from "../create-icon"

/** Pengguna terverifikasi */
export const UserCheckIcon = createIcon("UserCheckIcon", () => (
  <>
    <path d="M2.8 20.4a6.4 6.4 0 0 1 12.8 0v.4a1 1 0 0 1-1 1H3.8a1 1 0 0 1-1-1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="9.2" cy="8" r="4" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M15.6 11.4l1.9 1.9 3.2-3.4" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default UserCheckIcon
