import { createIcon } from "../create-icon"

/** Salin */
export const CopyIcon = createIcon("CopyIcon", () => (
  <>
    <rect x="8.5" y="8.5" width="12.5" height="12.5" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M6 3h6.5a3 3 0 0 1 3 3v6.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm0 2.2a.8.8 0 0 0-.8.8v6.5c0 .44.36.8.8.8h6.5a.8.8 0 0 0 .8-.8V6a.8.8 0 0 0-.8-.8z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CopyIcon
