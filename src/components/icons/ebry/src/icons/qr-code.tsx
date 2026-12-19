import { createIcon } from "../create-icon"

/** Kode QR */
export const QrCodeIcon = createIcon("QrCodeIcon", () => (
  <>
    <rect x="3" y="3" width="18" height="18" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="5.5" y="5.5" width="5" height="5" rx="1.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="13.5" y="5.5" width="5" height="5" rx="1.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="5.5" y="13.5" width="5" height="5" rx="1.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="13.6" y="13.6" width="2.2" height="2.2" rx="0.6" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="16.6" y="16.6" width="1.9" height="1.9" rx="0.6" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default QrCodeIcon
