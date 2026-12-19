import { createIcon } from "../create-icon"

/** Rekaman video */
export const VideoIcon = createIcon("VideoIcon", () => (
  <>
    <rect x="2.5" y="5.5" width="13.5" height="13" rx="3.2" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M17.4 10l3-2.1a.9.9 0 0 1 1.4.7v6.8a.9.9 0 0 1-1.4.7l-3-2.1z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default VideoIcon
