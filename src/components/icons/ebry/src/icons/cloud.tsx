import { createIcon } from "../create-icon"

/** Awan */
export const CloudIcon = createIcon("CloudIcon", () => (
  <>
    <path d="M7.5 19.5a4.5 4.5 0 0 1 0-9h.2a5.5 5.5 0 0 1 10.6 1.6 3.9 3.9 0 0 1-.8 7.4z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="8" y="14.8" width="8" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CloudIcon
