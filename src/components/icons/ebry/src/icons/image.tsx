import { createIcon } from "../create-icon"

/** Gambar */
export const ImageIcon = createIcon("ImageIcon", () => (
  <>
    <rect x="2.5" y="3.5" width="19" height="17" rx="3.4" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="8.4" cy="9" r="2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M3 17.4l4.6-4.4a1.4 1.4 0 0 1 2 0l3.2 3.2 2.4-2.4a1.4 1.4 0 0 1 2 0L21 15.6v1.6A3.3 3.3 0 0 1 17.7 20.5H6.3A3.3 3.3 0 0 1 3 17.4z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ImageIcon
