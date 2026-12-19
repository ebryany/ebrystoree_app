import { createIcon } from "../create-icon"

/** Saldo & Penarikan */
export const WalletIcon = createIcon("WalletIcon", () => (
  <>
    <rect x="2.5" y="5.5" width="18.5" height="14" rx="2.8" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M5 3.5h12.2a1.8 1.8 0 0 1 1.8 1.8v1.2H5.2A2.7 2.7 0 0 0 2.5 9.2V6A2.5 2.5 0 0 1 5 3.5z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="14.5" y="10.2" width="7" height="4.6" rx="2.3" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default WalletIcon
