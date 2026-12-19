import { createIcon } from "../create-icon"

/** Bintang */
export const StarIcon = createIcon("StarIcon", () => (
  <>
    <path d="M12 2.8l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17l-5.6 3.1 1.2-6.3L3 9.4l6.3-.8z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 7l1.3 2.9 3.2.4-2.3 2.2.6 3.2L12 14.1l-2.8 1.6.6-3.2-2.3-2.2 3.2-.4z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default StarIcon
