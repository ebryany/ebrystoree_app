import { createIcon } from "../create-icon"

/** Musik */
export const MusicIcon = createIcon("MusicIcon", () => (
  <>
    <circle cx="7" cy="17.4" r="3.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="17" cy="15.4" r="3.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M10.6 17.4V5.4l10-2.2v12.2" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default MusicIcon
