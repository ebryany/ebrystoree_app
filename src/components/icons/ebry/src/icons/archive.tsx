import { createIcon } from "../create-icon"

/** Arsipkan */
export const ArchiveIcon = createIcon("ArchiveIcon", () => (
  <>
    <rect x="3" y="9.5" width="18" height="11.5" rx="2.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="2.5" y="3" width="19" height="5.6" rx="2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="9" y="13.2" width="6" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ArchiveIcon
