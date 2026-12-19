import { createIcon } from "../create-icon"

/** Suara mati */
export const VolumeOffIcon = createIcon("VolumeOffIcon", () => (
  <>
    <path d="M3.6 9.6h3.6L12 5.6a1 1 0 0 1 1.6.8v11.2a1 1 0 0 1-1.6.8l-4.8-4H3.6a1 1 0 0 1-1-1v-2.8a1 1 0 0 1 1-1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M17 9.6l4 4.8" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M21 9.6l-4 4.8" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default VolumeOffIcon
