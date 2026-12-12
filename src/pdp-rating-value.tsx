import { Star } from "lucide-react";

export function ReviewStars({ rating }: { rating: number }) {
  return <span className="pdp-review-stars" aria-hidden="true">
    {[1, 2, 3, 4, 5].map(star => {
      const fill = Math.max(0, Math.min(1, rating - star + 1));
      return <span key={star}>
        <Star size={16} />
        {fill > 0 && <Star size={16} fill="currentColor" style={{ clipPath: `inset(0 ${(1 - fill) * 100}% 0 0)` }} />}
      </span>;
    })}
  </span>;
}

export function PdpRatingValue({ rating, count, demo = false }: { rating: number; count: number; demo?: boolean }) {
  return <span className="pdp-rating-value" aria-hidden="true">
    <span className="pdp-rating-score"><ReviewStars rating={rating} /><strong>{rating}</strong>
      {demo && <small className="muted">Demo</small>}
    </span>
    <small className="pdp-rating-count">({count})</small>
  </span>;
}
