import { createIcon } from "../create-icon"

/** Kilat */
export const ZapIcon = createIcon("ZapIcon", () => (
  <>
    <circle cx="12" cy="12" r="10" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M13.2 5L8 12.8h3.6l-.8 6.2 5.2-7.8h-3.6z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ZapIcon
