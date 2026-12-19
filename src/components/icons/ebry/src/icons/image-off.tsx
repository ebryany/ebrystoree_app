import { createIcon } from "../create-icon"

/** Tanpa gambar */
export const ImageOffIcon = createIcon("ImageOffIcon", () => (
  <>
    <rect x="2.5" y="3.5" width="19" height="17" rx="3.4" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="8.4" cy="9" r="2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M4.4 4.4l15.2 15.2" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ImageOffIcon
