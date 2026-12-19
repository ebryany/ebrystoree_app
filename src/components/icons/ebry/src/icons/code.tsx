import { createIcon } from "../create-icon"

/** Kode */
export const CodeIcon = createIcon("CodeIcon", () => (
  <>
    <rect x="2.5" y="4.5" width="19" height="15" rx="3.5" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M8.8 8.6L5.4 12l3.4 3.4" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M15.2 8.6l3.4 3.4-3.4 3.4" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CodeIcon
