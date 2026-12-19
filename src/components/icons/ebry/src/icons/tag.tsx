import { createIcon } from "../create-icon"

/** Label harga */
export const TagIcon = createIcon("TagIcon", () => (
  <>
    <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h6.3a2 2 0 0 1 1.4.6l8.2 8.2a2 2 0 0 1 0 2.8l-6.3 6.3a2 2 0 0 1-2.8 0L3.6 12.6A2 2 0 0 1 3 11.2z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <circle cx="8" cy="8" r="1.9" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default TagIcon
