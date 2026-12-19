import { createIcon } from "../create-icon"

/** Pengguna */
export const UserIcon = createIcon("UserIcon", () => (
  <>
    <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0v.3a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="12" cy="8" r="4.4" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default UserIcon
