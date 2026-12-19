import { createIcon } from "../create-icon"

/** Kamera */
export const CameraIcon = createIcon("CameraIcon", () => (
  <>
    <rect x="2.5" y="6.5" width="19" height="14" rx="3.4" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M8.6 6.5l1.1-2a1.6 1.6 0 0 1 1.4-.8h1.8a1.6 1.6 0 0 1 1.4.8l1.1 2z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M7.6 13.4a4.4 4.4 0 1 0 8.8 0a4.4 4.4 0 1 0 -8.8 0zM9.6 13.4a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CameraIcon
