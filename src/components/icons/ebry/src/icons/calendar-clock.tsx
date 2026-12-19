import { createIcon } from "../create-icon"

/** Jadwal */
export const CalendarClockIcon = createIcon("CalendarClockIcon", () => (
  <>
    <rect x="3" y="4.5" width="18" height="16.5" rx="3" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M6 4.5h12a3 3 0 0 1 3 3V9H3V7.5a3 3 0 0 1 3-3z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M8 3.6v2" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M16 3.6v2" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M11 15.6a4.6 4.6 0 1 0 9.2 0a4.6 4.6 0 1 0 -9.2 0zM12.8 15.6a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0z" stroke="none" fillRule="evenodd" clipRule="evenodd" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <path d="M15.6 13.8v1.9l1.2.8" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default CalendarClockIcon
