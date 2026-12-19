import { createIcon } from "../create-icon"

/** Cari dokumen */
export const FileSearchIcon = createIcon("FileSearchIcon", () => (
  <>
    <path d="M4.5 5A2.5 2.5 0 0 1 7 2.5h6.8l5.7 5.7V19a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 19z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M13.8 2.5V6a2.2 2.2 0 0 0 2.2 2.2h3.5z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M8.4 14.6a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0zM10.1 14.6a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M14.2 17.2l2.2 2.2" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default FileSearchIcon
