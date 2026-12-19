import { createIcon } from "../create-icon"

/** Kotak masuk */
export const InboxIcon = createIcon("InboxIcon", () => (
  <>
    <path d="M3 13.5l2.6-8.2A2.4 2.4 0 0 1 7.9 3.6h8.2a2.4 2.4 0 0 1 2.3 1.7L21 13.5v4.6a2.9 2.9 0 0 1-2.9 2.9H5.9A2.9 2.9 0 0 1 3 18.1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M3.6 13.5h5.2l.8 2a2.8 2.8 0 0 0 4.8 0l.8-2h5.2" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default InboxIcon
