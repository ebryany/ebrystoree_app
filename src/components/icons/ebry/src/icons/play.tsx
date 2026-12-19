import { createIcon } from "../create-icon"

/** Putar media */
export const PlayIcon = createIcon("PlayIcon", () => (
  <>
    <path d="M7 4.6v14.8a1.4 1.4 0 0 0 2.1 1.2l12-7.4a1.4 1.4 0 0 0 0-2.4L9.1 3.4A1.4 1.4 0 0 0 7 4.6z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M10 9.2v5.6l4.6-2.8z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PlayIcon
