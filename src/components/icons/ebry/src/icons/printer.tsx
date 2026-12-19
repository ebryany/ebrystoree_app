import { createIcon } from "../create-icon"

/** Cetak */
export const PrinterIcon = createIcon("PrinterIcon", () => (
  <>
    <rect x="3" y="8.5" width="18" height="9" rx="2.8" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="6.5" y="3" width="11" height="5.5" rx="1.4" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="6.5" y="14.5" width="11" height="6.5" rx="1.4" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PrinterIcon
