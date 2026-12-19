import { createIcon } from "../create-icon"

/** Lokasi */
export const MapPinIcon = createIcon("MapPinIcon", () => (
  <>
    <path d="M12 2.5a7.2 7.2 0 0 1 7.2 7.2c0 5-4.6 9.4-6.7 11.4a.8.8 0 0 1-1 0C9.4 19.1 4.8 14.7 4.8 9.7A7.2 7.2 0 0 1 12 2.5z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="12" cy="9.7" r="2.8" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default MapPinIcon
