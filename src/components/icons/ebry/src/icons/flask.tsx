import { createIcon } from "../create-icon"

/** Eksperimen */
export const FlaskIcon = createIcon("FlaskIcon", () => (
  <>
    <path d="M9 3h6v6l4.6 8.4A2.4 2.4 0 0 1 17.5 21h-11a2.4 2.4 0 0 1-2.1-3.6L9 9z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="8" y="2.6" width="8" height="2" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M7.2 15.4h9.6" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default FlaskIcon
