import { useState } from "react";
import { Star } from "lucide-react";
import { demoProductReviews, demoReviewSummary } from "./demo-product-reviews";
import { jumpToPdpSection } from "./pdp-content";
import { PdpRatingBreakdown } from "./pdp-rating-breakdown";
import { reviewBreakdown, stars } from "./pdp-review-summary";

const demoReviewsHeading = "pdp-demo-reviews";
const initialReviewCount = 2;
const breakdown = reviewBreakdown(demoReviewSummary);

function ReviewStars({ rating }: { rating: number }) {
  return <span className="pdp-demo-review-stars" aria-hidden="true">
    {[1, 2, 3, 4, 5].map(star => {
      const fill = Math.max(0, Math.min(1, rating - star + 1));
      return <span key={star}>
        <Star size={16} />
        {fill > 0 && <Star size={16} fill="currentColor" style={{ clipPath: `inset(0 ${(1 - fill) * 100}% 0 0)` }} />}
      </span>;
    })}
  </span>;
}

export function PdpDemoReviewRating() {
  return <button type="button" className="pdp-review-jump"
    onClick={event => jumpToPdpSection(event.currentTarget, demoReviewsHeading)}>
    <ReviewStars rating={demoReviewSummary.average_rating} />
    <span>Demo rating · {demoReviewSummary.average_rating} out of 5 · {demoReviewSummary.review_count} sample reviews</span>
  </button>;
}

export function PdpDemoReviews() {
  const [rating, setRating] = useState(0);
  const [limit, setLimit] = useState(initialReviewCount);
  const matches = demoProductReviews.filter(review => !rating || review.rating === rating);
  const reviews = matches.slice(0, limit);

  return <section className="record market-stack" aria-labelledby={demoReviewsHeading}>
    <h2 id={demoReviewsHeading} className="pdp-reviews-heading" tabIndex={-1}>Demo ratings &amp; reviews</h2>
    <p>Illustrative ratings and reviews for the LOCAIZ demo.</p>
    <div className="pdp-demo-rating-summary">
      <ReviewStars rating={demoReviewSummary.average_rating} />
      <strong>{demoReviewSummary.average_rating} out of 5 · {demoReviewSummary.review_count} sample reviews</strong>
    </div>
    <PdpRatingBreakdown rows={breakdown} />
    <div className="actions pdp-review-filters">
      <label>Filter sample reviews
        <select value={rating} onChange={event => {
          setRating(Number(event.target.value));
          setLimit(initialReviewCount);
        }}>
          <option value={0}>All ratings</option>
          {stars.map(star => <option key={star} value={star}>{star} {star === 1 ? "star" : "stars"}</option>)}
        </select>
      </label>
    </div>
    <p role="status">{matches.length ? `Showing ${reviews.length} of ${matches.length} sample reviews` : "No sample reviews for this rating."}</p>
    {reviews.map(review => <article className="record market-stack" key={review.id}>
      <h3>{review.title}</h3>
      <div className="pdp-demo-rating-summary"><ReviewStars rating={review.rating} /><span>{review.rating} out of 5 · Sample review</span></div>
      <p>{review.body}</p>
    </article>)}
    {reviews.length < matches.length && <button type="button" className="outline"
      onClick={() => setLimit(limit + initialReviewCount)}>View more sample reviews</button>}
  </section>;
}
