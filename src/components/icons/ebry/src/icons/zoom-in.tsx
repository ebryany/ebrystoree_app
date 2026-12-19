import { createIcon } from "../create-icon"

/** Perbesar tampilan */
export const ZoomInIcon = createIcon("ZoomInIcon", () => (
  <>
    <circle cx="10.6" cy="10.6" r="7.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M10.6 3a7.6 7.6 0 1 0 0 15.2 7.6 7.6 0 0 0 0-15.2zm0 2.5a5.1 5.1 0 1 1 0 10.2 5.1 5.1 0 0 1 0-10.2z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M16.2 16.2l4.4 4.4" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M10.6 8.2v4.8" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M8.2 10.6H13" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ZoomInIcon
