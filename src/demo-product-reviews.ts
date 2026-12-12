import { stars } from "./pdp-review-summary";

export const demoReviewedProduct = "studio-headphones";

export const demoProductReviews = [
  { id: "desk", rating: 5, title: "Comfortable at my desk", body: "I liked the soft ear pads for longer listening sessions." },
  { id: "fit", rating: 4, title: "A snug fit", body: "The headband felt snug at first. A small adjustment made it more comfortable." },
  { id: "gift", rating: 5, title: "A tidy gift presentation", body: "I chose the Gift packaging option and liked how neatly it was presented." },
  { id: "pairing", rating: 4, title: "Easy to get started", body: "Pairing with my phone was straightforward. I would have liked a longer printed quick-start guide." },
];

export const demoReviewSummary = {
  review_count: demoProductReviews.length,
  average_rating: demoProductReviews.reduce((sum, review) => sum + review.rating, 0) / demoProductReviews.length,
  star_counts: stars.map(rating => demoProductReviews.filter(review => review.rating === rating).length),
};
