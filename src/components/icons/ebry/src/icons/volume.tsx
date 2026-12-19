import { createIcon } from "../create-icon"

/** Suara nyala */
export const VolumeIcon = createIcon("VolumeIcon", () => (
  <>
    <path d="M3.6 9.6h3.6L12 5.6a1 1 0 0 1 1.6.8v11.2a1 1 0 0 1-1.6.8l-4.8-4H3.6a1 1 0 0 1-1-1v-2.8a1 1 0 0 1 1-1z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M16.8 9.2a4 4 0 0 1 0 5.6" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M19 7.6a6.2 6.2 0 0 1 0 8.8" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default VolumeIcon
