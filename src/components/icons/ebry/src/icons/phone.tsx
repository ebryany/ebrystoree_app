import { createIcon } from "../create-icon"

/** Telepon */
export const PhoneIcon = createIcon("PhoneIcon", () => (
  <>
    <path d="M5.6 3h3a1.6 1.6 0 0 1 1.5 1.1l1 3a1.6 1.6 0 0 1-.4 1.6l-1.6 1.5a11 11 0 0 0 5.2 5.2l1.5-1.6a1.6 1.6 0 0 1 1.6-.4l3 1a1.6 1.6 0 0 1 1.1 1.5v3A1.9 1.9 0 0 1 19 21C10.7 21 3 13.3 3 5a2 2 0 0 1 2.6-2z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="15.6" cy="8.4" r="1.4" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PhoneIcon
