import { createIcon } from "../create-icon"

/** Tugas selesai */
export const ClipboardCheckIcon = createIcon("ClipboardCheckIcon", () => (
  <>
    <rect x="4.5" y="4" width="15" height="17.5" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="8.5" y="2.5" width="7" height="4" rx="1.8" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M8.8 13.4l2.4 2.4 4.2-4.4" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ClipboardCheckIcon
