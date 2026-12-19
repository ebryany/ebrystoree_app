import { createIcon } from "../create-icon"

/** Simpan berkas */
export const SaveIcon = createIcon("SaveIcon", () => (
  <>
    <rect x="3" y="3" width="18" height="18" rx="3.4" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="7" y="3" width="9" height="5.6" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="6.8" y="13.2" width="10.4" height="7.8" rx="1.5" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default SaveIcon
