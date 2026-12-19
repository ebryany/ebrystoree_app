import { createIcon } from "../create-icon"

/** Paket dibuka */
export const PackageOpenIcon = createIcon("PackageOpenIcon", () => (
  <>
    <rect x="3" y="11" width="18" height="10" rx="2.6" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M3.2 11L6 4.6a1.5 1.5 0 0 1 1.4-.9h9.2a1.5 1.5 0 0 1 1.4.9L20.8 11z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="10" y="14.4" width="4" height="2.2" rx="1.1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PackageOpenIcon
