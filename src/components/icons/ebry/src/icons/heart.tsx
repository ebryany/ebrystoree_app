import { createIcon } from "../create-icon"

/** Suka */
export const HeartIcon = createIcon("HeartIcon", () => (
  <>
    <path d="M12 20.8C6.4 16.6 3 13.3 3 9.4A4.9 4.9 0 0 1 7.9 4.5c1.7 0 3.2.9 4.1 2.2.9-1.3 2.4-2.2 4.1-2.2A4.9 4.9 0 0 1 21 9.4c0 3.9-3.4 7.2-9 11.4z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 16.5c-2.8-2.2-4.6-3.9-4.6-5.9A2.4 2.4 0 0 1 9.8 8.2c.9 0 1.7.5 2.2 1.2.5-.7 1.3-1.2 2.2-1.2a2.4 2.4 0 0 1 2.4 2.4c0 2-1.8 3.7-4.6 5.9z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default HeartIcon
