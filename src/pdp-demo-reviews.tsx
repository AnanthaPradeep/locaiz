import { useState } from "react";
import { demoProductReviews, demoReviewSummary } from "./demo-product-reviews";
import { jumpToPdpSection, usePdpHeadingTarget } from "./pdp-content";
import { PdpRatingBreakdown } from "./pdp-rating-breakdown";
import { PdpRatingValue, ReviewStars } from "./pdp-rating-value";
import { reviewBreakdown, stars } from "./pdp-review-summary";

const demoReviewsHeading = "pdp-demo-reviews";
const initialReviewCount = 2;
const breakdown = reviewBreakdown(demoReviewSummary);
const demoRatingLabel = `Demo rating · ${demoReviewSummary.average_rating} out of 5 · ${demoReviewSummary.review_count} sample reviews`;

export function PdpDemoReviewRating() {
  return <button type="button" className="pdp-review-jump" aria-label={demoRatingLabel}
    onClick={event => jumpToPdpSection(event.currentTarget, demoReviewsHeading)}>
    <PdpRatingValue rating={demoReviewSummary.average_rating} count={demoReviewSummary.review_count} demo />
  </button>;
}

export function PdpDemoReviews() {
  const heading = usePdpHeadingTarget(demoReviewsHeading);
  const [rating, setRating] = useState(0);
  const [limit, setLimit] = useState(initialReviewCount);
  const matches = demoProductReviews.filter(review => !rating || review.rating === rating);
  const reviews = matches.slice(0, limit);

  return <section className="record market-stack" aria-labelledby={demoReviewsHeading}>
    <h2 ref={heading} id={demoReviewsHeading} className="pdp-reviews-heading" tabIndex={-1}>Demo ratings &amp; reviews</h2>
    <p>Illustrative ratings and reviews for the LOCAIZ demo.</p>
    <div role="group" aria-label={demoRatingLabel}>
      <PdpRatingValue rating={demoReviewSummary.average_rating} count={demoReviewSummary.review_count} />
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
      <div className="pdp-rating-score" role="group" aria-label={`${review.rating} out of 5 · Sample review`}>
        <ReviewStars rating={review.rating} /><strong aria-hidden="true">{review.rating}</strong><small aria-hidden="true">Sample review</small>
      </div>
      <p>{review.body}</p>
    </article>)}
    {reviews.length < matches.length && <button type="button" className="outline"
      onClick={() => setLimit(limit + initialReviewCount)}>View more sample reviews</button>}
  </section>;
}
