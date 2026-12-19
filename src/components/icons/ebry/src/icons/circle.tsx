import { createIcon } from "../create-icon"

/** Lingkaran */
export const CircleIcon = createIcon("CircleIcon", () => (
  <>
    <circle cx="12" cy="12" r="9.5" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0 -19 0zM4.4 12a7.6 7.6 0 1 0 15.2 0a7.6 7.6 0 1 0 -15.2 0z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CircleIcon
