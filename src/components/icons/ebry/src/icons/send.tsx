import { createIcon } from "../create-icon"

/** Kirim */
export const SendIcon = createIcon("SendIcon", () => (
  <>
    <path d="M21 3.6L3.6 10.4a1 1 0 0 0 .05 1.9l6.1 2.1 2.1 6.1a1 1 0 0 0 1.9.05z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M10.2 13.8L15.4 8.6" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default SendIcon
