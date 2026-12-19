import { createIcon } from "../create-icon"

/** Dilarang */
export const BanIcon = createIcon("BanIcon", () => (
  <>
    <circle cx="12" cy="12" r="10" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM4.2 12a7.8 7.8 0 1 0 15.6 0a7.8 7.8 0 1 0 -15.6 0z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M6.8 6.8l10.4 10.4" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default BanIcon
