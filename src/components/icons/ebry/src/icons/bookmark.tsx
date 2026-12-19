import { createIcon } from "../create-icon"

/** Simpan */
export const BookmarkIcon = createIcon("BookmarkIcon", () => (
  <>
    <path d="M6.5 3h11a1.8 1.8 0 0 1 1.8 1.8v16.2l-7.3-4.4-7.3 4.4V4.8A1.8 1.8 0 0 1 6.5 3z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M9 7.6h6" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default BookmarkIcon
