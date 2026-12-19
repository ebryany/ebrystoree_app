import { createIcon } from "../create-icon"

/** Grafik lingkaran */
export const PieChartIcon = createIcon("PieChartIcon", () => (
  <>
    <circle cx="12" cy="12" r="10" stroke="none" style={{ fill: "var(--ebry-ic-body, currentColor)", fillOpacity: "var(--ebry-ic-body-opacity, 0.3)" }} />
    <path d="M12 12V3.6A8.4 8.4 0 0 1 20.4 12z" stroke="none" style={{ fill: "var(--ebry-ic-detail, currentColor)", fillOpacity: "var(--ebry-ic-detail-opacity, 1)" }} />
  </>
))

export default PieChartIcon
