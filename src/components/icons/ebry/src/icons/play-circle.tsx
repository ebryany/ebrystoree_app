import { createIcon } from "../create-icon"

/** Putar */
export const PlayCircleIcon = createIcon("PlayCircleIcon", () => (
  <>
    <circle cx="12" cy="12" r="10" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M10.2 8.6v6.8a.7.7 0 0 0 1.07.6l5.4-3.4a.7.7 0 0 0 0-1.2l-5.4-3.4a.7.7 0 0 0-1.07.6z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PlayCircleIcon
