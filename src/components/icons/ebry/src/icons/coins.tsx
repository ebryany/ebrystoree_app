import { createIcon } from "../create-icon"

/** Koin */
export const CoinsIcon = createIcon("CoinsIcon", () => (
  <>
    <circle cx="9" cy="9" r="6.5" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M8.5 15a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0zM11 15a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CoinsIcon
