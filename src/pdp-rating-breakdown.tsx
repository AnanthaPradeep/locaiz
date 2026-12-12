import type { reviewBreakdown } from "./pdp-review-summary";

export function PdpRatingBreakdown({ rows }: { rows: ReturnType<typeof reviewBreakdown> }) {
  return <ul className="pdp-review-breakdown" aria-label="Rating breakdown">
    {rows.map(({ rating, count, percent }) => <li key={rating}>
      <span>{rating} {rating === 1 ? "star" : "stars"}</span>
      <span className="pdp-rating-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
      <span>{count} ({percent}%)</span>
    </li>)}
  </ul>;
}
