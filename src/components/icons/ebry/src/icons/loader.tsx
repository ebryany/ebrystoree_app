import { createIcon } from "../create-icon"

/** Memuat */
export const LoaderIcon = createIcon("LoaderIcon", () => (
  <>
    <circle cx="12" cy="12" r="10" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 3.6a8.4 8.4 0 0 1 8.4 8.4" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default LoaderIcon
