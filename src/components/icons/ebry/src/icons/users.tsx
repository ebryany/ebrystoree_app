import { createIcon } from "../create-icon"

/** Pengguna banyak */
export const UsersIcon = createIcon("UsersIcon", () => (
  <>
    <path d="M2.8 20.4a6.2 6.2 0 0 1 12.4 0v.4a1 1 0 0 1-1 1H3.8a1 1 0 0 1-1-1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="9" cy="8.2" r="3.8" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M16 14.2a5 5 0 0 1 5.2 4.8v1.4a1 1 0 0 1-1 1H17" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="16.8" cy="8.6" r="2.8" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default UsersIcon
