export const reviewPageSize = 10;
export const stars = [5, 4, 3, 2, 1] as const;

export type ReviewSummary = { review_count: number; average_rating: number | null; star_counts: number[] };
export type ReviewCursor = { id: string; created_at: string };
export type PublicReview = ReviewCursor & { rating: number; body: string; purchased_variant: string | null };

export function reviewBreakdown(summary: ReviewSummary) {
  return stars.map((rating, index) => {
    const count = summary.star_counts[index] ?? 0;
    const percent = summary.review_count ? Math.round(count * 100 / summary.review_count) : 0;
    return { rating, count, percent };
  });
}

export function splitReviewPage(entries: PublicReview[]) {
  const items = entries.slice(0, reviewPageSize);
  const last = items.at(-1);
  return { items, next: entries.length > reviewPageSize && last
    ? { id: last.id, created_at: last.created_at } : undefined };
}
