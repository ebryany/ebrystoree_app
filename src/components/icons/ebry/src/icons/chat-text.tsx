import { createIcon } from "../create-icon"

/** Chat teks */
export const ChatTextIcon = createIcon("ChatTextIcon", () => (
  <>
    <path d="M5.2 3.5h13.6A2.7 2.7 0 0 1 21.5 6.2v9a2.7 2.7 0 0 1-2.7 2.7H9.6l-4.6 3.2a.9.9 0 0 1-1.4-.74V17.9h-.1a1 1 0 0 1-1-1V6.2A2.7 2.7 0 0 1 5.2 3.5z" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <rect x="6.8" y="7.2" width="10.4" height="2" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="6.8" y="10.6" width="10.4" height="2" rx="1" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
    <rect x="6.8" y="14" width="5.4" height="1.8" rx="0.9" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default ChatTextIcon
