import { createIcon } from "../create-icon"

/** Sunting */
export const EditIcon = createIcon("EditIcon", () => (
  <>
    <path d="M4 20.2l.8-4.2L16.4 4.4a2.2 2.2 0 0 1 3.1 0l.1.1a2.2 2.2 0 0 1 0 3.1L8 19.2z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M14.6 6.4l3 3" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default EditIcon
