import { createIcon } from "../create-icon"

/** Tautan luar */
export const ExternalLinkIcon = createIcon("ExternalLinkIcon", () => (
  <>
    <rect x="3" y="6.4" width="14.6" height="14.6" rx="3.4" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M13 4h7v7" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M20 4l-8.4 8.4" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ExternalLinkIcon
