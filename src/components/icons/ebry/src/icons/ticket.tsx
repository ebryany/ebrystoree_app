import { createIcon } from "../create-icon"

/** Tiket & Voucher */
export const TicketIcon = createIcon("TicketIcon", () => (
  <>
    <rect x="2.5" y="5.5" width="19" height="13" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="13.6" y="7.8" width="2" height="2.4" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="13.6" y="10.9" width="2" height="2.4" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="13.6" y="14" width="2" height="2.4" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="5.6" y="9.4" width="5.4" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default TicketIcon
