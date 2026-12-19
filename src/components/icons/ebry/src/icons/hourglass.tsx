import { createIcon } from "../create-icon"

/** Menunggu */
export const HourglassIcon = createIcon("HourglassIcon", () => (
  <>
    <path d="M7.5 5h9v2.6a4 4 0 0 1-1.6 3.2L13 12l1.9 1.2a4 4 0 0 1 1.6 3.2V19h-9v-2.6a4 4 0 0 1 1.6-3.2L11 12l-1.9-1.2A4 4 0 0 1 7.5 7.6z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="5.5" y="2.6" width="13" height="2.4" rx="1.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="5.5" y="19" width="13" height="2.4" rx="1.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default HourglassIcon
