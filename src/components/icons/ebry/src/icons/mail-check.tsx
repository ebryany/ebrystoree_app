import { createIcon } from "../create-icon"

/** Surel terkirim */
export const MailCheckIcon = createIcon("MailCheckIcon", () => (
  <>
    <rect x="2.5" y="5" width="19" height="14" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M4.4 8.4l6.6 4.6a1.7 1.7 0 0 0 2 0l6.6-4.6" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M14.6 16.4l1.8 1.8 3.4-3.6" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default MailCheckIcon
