import { createIcon } from "../create-icon"

/** Pesanan & Struk */
export const ReceiptIcon = createIcon("ReceiptIcon", () => (
  <>
    <path d="M4.5 4.4A2.2 2.2 0 0 1 6.7 2.2h10.6a2.2 2.2 0 0 1 2.2 2.2v16.7a.7.7 0 0 1-1.1.56L16.5 20l-2.2 1.7a.7.7 0 0 1-.86 0L12 20.5l-1.44 1.2a.7.7 0 0 1-.86 0L7.5 20l-1.9 1.66a.7.7 0 0 1-1.1-.56z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="7.6" y="6.4" width="8.8" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="7.6" y="10.7" width="8.8" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="7.6" y="15" width="5.4" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ReceiptIcon
