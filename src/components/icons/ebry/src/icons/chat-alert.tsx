import { createIcon } from "../create-icon"

/** Chat peringatan */
export const ChatAlertIcon = createIcon("ChatAlertIcon", () => (
  <>
    <path d="M5.2 3.5h13.6A2.7 2.7 0 0 1 21.5 6.2v9a2.7 2.7 0 0 1-2.7 2.7H9.6l-4.6 3.2a.9.9 0 0 1-1.4-.74V17.9h-.1a1 1 0 0 1-1-1V6.2A2.7 2.7 0 0 1 5.2 3.5z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 6.8v4" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--ebry-ic-detail, currentColor)", strokeOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <circle cx="12" cy="14" r="1.2" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ChatAlertIcon
