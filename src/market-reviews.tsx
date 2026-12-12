import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { jumpToPdpSection, usePdpHeadingTarget } from "./pdp-content";
import { PdpRatingBreakdown } from "./pdp-rating-breakdown";
import { PdpRatingValue } from "./pdp-rating-value";
import { reviewBreakdown, splitReviewPage, stars, type PublicReview, type ReviewCursor, type ReviewSummary } from "./pdp-review-summary";
import { useMarketMutation, useMarketSession } from "./market-account";
import { formText, marketClient } from "./market-foundation";

type Review = {
  id: string;
  target: "product" | "supplier";
  rating: number;
  body: string;
  state: "pending" | "published" | "hidden";
  created_at?: string;
};
const fields = "id,target,rating,body,state,created_at";
async function reviewAction(command: string, payload: Record<string, unknown>) {
  const { data, error } = await marketClient!.rpc("market_review_action", {
    command,
    payload,
  });
  if (error) throw error;
  return data;
}
function ReviewFields({ existing }: { existing?: Review }) {
  return (
    <>
      <label>
        Rating
        <select name="rating" defaultValue={existing?.rating ?? 5}>
          {[5, 4, 3, 2, 1].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <label>
        Review
        <textarea
          name="body"
          minLength={10}
          maxLength={2000}
          defaultValue={existing?.body}
          required
        />
      </label>
    </>
  );
}

export function ReviewPurchase({
  order,
  product,
}: {
  order: string;
  product: boolean;
}) {
  const mutation = useMarketMutation();
  const own = useQuery({
    queryKey: ["market", "own-reviews", order],
    queryFn: () => reviewAction("own", { id: order }) as Promise<Review[]>,
  });
  return (
    <details className="record">
      <summary>Review this completed purchase</summary>
      {own.isPending && <p role="status">Checking review eligibility</p>}
      {own.isError && (
        <p>
          Review eligibility could not be confirmed.{" "}
          <button className="outline" onClick={() => void own.refetch()}>
            Check eligibility again
          </button>
        </p>
      )}
      {own.isSuccess &&
        (product ? ["supplier", "product"] : ["supplier"]).map((target) => {
          const existing = own.data.find((review) => review.target === target);
          return (
            <form
              className="form"
              key={target + (existing?.id ?? "new")}
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                void mutation.run(
                  () =>
                    reviewAction("save", {
                      id: order,
                      target,
                      rating: formText(fields, "rating"),
                      body: formText(fields, "body"),
                    }),
                  "Review sent for moderation.",
                );
              }}
            >
              <h4>
                {target === "product" ? "Product review" : "Supplier review"}
              </h4>
              {existing && (
                <p>
                  Current status {existing.state}. Edits return the review to
                  moderation.
                </p>
              )}
              <ReviewFields existing={existing} />
              <button className="button" disabled={mutation.pending}>
                {existing ? "Save review edit" : "Submit review"}
              </button>
            </form>
          );
        })}
      {mutation.feedback}
    </details>
  );
}

const pdpReviewsId = "pdp-verified-reviews";
const reviewDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

function useReviewOverview(business: string | null, product: string | null) {
  return useQuery({
    queryKey: ["market", "review-overview", business, product],
    queryFn: async () => {
      const { data, error } = await marketClient!.rpc("market_review_overview", {
        subject_business: business, subject_product: product,
      }).single().overrideTypes<ReviewSummary,{merge:false}>();
      if (error) throw error;
      if (!data) throw new Error("Review overview is unavailable");
      return data;
    },
  });
}

export function PdpReviewRating({ product }: { product: string }) {
  const review = useReviewOverview(null, product);
  if (review.isPending) return <p role="status">Loading verified reviews</p>;
  if (review.isError) return <div className="actions">
    <span role="status">Reviews could not be loaded</span>
    <button type="button" className="outline" onClick={() => void review.refetch()}>Retry reviews</button>
  </div>;
  const summary = review.data;
  if (!summary.review_count) return <p className="pdp-maker">No verified product reviews yet</p>;
  const ratingLabel = `${summary.average_rating} out of 5 · ${summary.review_count} verified product ${summary.review_count === 1 ? "review" : "reviews"}`;
  return <button className="pdp-review-jump" type="button"
    aria-label={ratingLabel}
    onClick={event => jumpToPdpSection(event.currentTarget, pdpReviewsId)}>
    <PdpRatingValue rating={summary.average_rating ?? 0} count={summary.review_count} />
  </button>;
}

export function PublicReviews({ business = null, product = null }: {
  business?: string | null; product?: string | null;
}) {
  const heading = usePdpHeadingTarget(pdpReviewsId);
  const session = useMarketSession();
  const mutation = useMarketMutation();
  const [star,setStar] = useState<number | null>(null);
  const overview = useReviewOverview(business, product);
  const summary = overview.data;
  const breakdown = summary ? reviewBreakdown(summary) : [];
  const matches = star===null ? summary?.review_count : breakdown.find(row=>row.rating===star)?.count;
  const reviews = useInfiniteQuery({
    queryKey: ["market", "public-review-pages", business, product, star],
    enabled: !!matches && overview.isSuccess,
    initialPageParam: null as ReviewCursor | null,
    queryFn: async ({pageParam}) => {
      const {data,error} = await marketClient!.rpc("market_review_page", {
        subject_business: business, subject_product: product, star,
        cursor_at: pageParam?.created_at ?? null, cursor_id: pageParam?.id ?? null,
      });
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Review page is unavailable");
      return splitReviewPage(data as PublicReview[]);
    },
    getNextPageParam: last => last.next,
  });
  const entries = [...new Map(reviews.data?.pages.flatMap(page=>page.items.map(row=>[row.id,row] as const))).values()];
  return (
    <section className="record market-stack" aria-label="Verified reviews">
      <h2 ref={product ? heading : undefined} id={product ? pdpReviewsId : undefined} className="pdp-reviews-heading" tabIndex={product ? -1 : undefined}>Verified reviews</h2>
      {overview.isPending && <p role="status">Loading reviews</p>}
      {overview.isError && <p role="alert">Unable to load reviews.{" "}
        <button className="outline" onClick={() => void overview.refetch()}>Retry reviews</button>
      </p>}
      {overview.isSuccess && (overview.data.review_count > 0 ? <>
        {product ? <div role="group" aria-label={`${overview.data.average_rating} out of 5 from ${overview.data.review_count} verified product reviews`}>
          <PdpRatingValue rating={overview.data.average_rating ?? 0} count={overview.data.review_count} />
        </div> : <p>{overview.data.average_rating} out of 5 from {overview.data.review_count} verified supplier reviews</p>}
        <PdpRatingBreakdown rows={breakdown} />
        <div className="actions pdp-review-filters">
          <label>Filter reviews
            <select value={star ?? ""} onChange={event => setStar(event.target.value ? Number(event.target.value) : null)}>
              <option value="">All reviews</option>
              {stars.map(rating => <option key={rating} value={rating}>{rating} {rating===1 ? "star" : "stars"}</option>)}
            </select>
          </label>
          <span>Most recent</span>
        </div>
        <p role="status">{!matches ? `No verified ${star}-star reviews yet` :
          reviews.isLoading ? "Loading matching reviews" : `Showing ${entries.length} of ${matches} matching reviews`}</p>
        {matches===0 && <button type="button" className="outline" onClick={() => setStar(null)}>Clear rating filter</button>}
      </> : <p>No published verified reviews yet.</p>)}
      {reviews.isError && <p role="alert">Unable to load matching reviews.{" "}
        <button type="button" className="outline" onClick={() => void (reviews.isFetchNextPageError
          ? reviews.fetchNextPage() : reviews.refetch())}>Retry matching reviews</button>
      </p>}
      {!!matches && overview.isSuccess && entries.map((review) => (
        <article className="record" key={review.id}>
          <h3>{review.rating} out of 5</h3>
          <p className="muted">Verified purchase</p>
          <p><time dateTime={review.created_at}>{reviewDate.format(new Date(review.created_at))}</time></p>
          {review.purchased_variant && <p>Purchased variant · {review.purchased_variant}</p>}
          <p className="journey-message">{review.body}</p>
          {session && (
            <details>
              <summary>Report review</summary>
              <form
                className="form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const reason = formText(
                    new FormData(event.currentTarget),
                    "reason",
                  );
                  void mutation.run(
                    () => reviewAction("report", { id: review.id, reason }),
                    "Review report sent.",
                  );
                }}
              >
                <label>
                  Report reason
                  <textarea
                    name="reason"
                    minLength={10}
                    maxLength={1000}
                    required
                  />
                </label>
                <button className="outline" disabled={mutation.pending}>
                  Send review report
                </button>
              </form>
            </details>
          )}
        </article>
      ))}
      {!!matches && (reviews.hasNextPage || (reviews.data?.pages.length ?? 0)>1) &&
        <button type="button" className="outline" aria-disabled={!reviews.hasNextPage || reviews.isFetching}
          onClick={() => { if (reviews.hasNextPage && !reviews.isFetching) void reviews.fetchNextPage(); }}>
          {reviews.isFetchingNextPage ? "Loading more reviews" : reviews.hasNextPage ? "View more reviews" : "All matching reviews shown"}
        </button>}
      {mutation.feedback}
    </section>
  );
}

export function ReviewModeration() {
  const mutation = useMarketMutation();
  const queue = useQuery({
    queryKey: ["market", "review-moderation"],
    queryFn: async () => {
      const [pending, reports] = await Promise.all([
        marketClient!
          .from("market_reviews")
          .select(fields)
          .eq("state", "pending")
          .order("created_at")
          .limit(30),
        marketClient!
          .from("market_review_audit")
          .select("id,review_id,note")
          .eq("action", "reported")
          .order("id", { ascending: false })
          .limit(30),
      ]);
      if (pending.error) throw pending.error;
      if (reports.error) throw reports.error;
      const ids = [...new Set(reports.data.map((report) => report.review_id))];
      const flagged = ids.length
        ? await marketClient!
            .from("market_reviews")
            .select(fields)
            .in("id", ids)
            .eq("state", "published")
        : null;
      if (flagged?.error) throw flagged.error;
      return {
        entries: [
          ...(pending.data as Review[]),
          ...((flagged?.data as Review[]) ?? []),
        ],
        reports: reports.data,
      };
    },
  });
  return (
    <section className="record market-stack" aria-label="Review moderation">
      <h2>Review moderation</h2>
      {queue.isPending && <p role="status">Loading reviews</p>}
      {queue.isError && (
        <p role="alert">
          Unable to load review moderation.{" "}
          <button className="outline" onClick={() => void queue.refetch()}>
            Retry moderation
          </button>
        </p>
      )}
      {queue.data?.entries.length === 0 && (
        <p>No pending or reported published reviews.</p>
      )}
      {queue.data?.entries.map((review) => (
        <form
          className="record form"
          key={review.id}
          onSubmit={(event) => {
            event.preventDefault();
            const button = (event.nativeEvent as SubmitEvent)
              .submitter as HTMLButtonElement;
            const reason = formText(
              new FormData(event.currentTarget),
              "reason",
            );
            void mutation.run(
              () =>
                reviewAction("moderate", {
                  id: review.id,
                  state: button.value,
                  reason,
                }),
              "Moderation decision saved.",
            );
          }}
        >
          <p>
            {review.target} · {review.rating} out of 5 · {review.state}
          </p>
          <p className="journey-message">{review.body}</p>
          {queue.data?.reports
            .filter((report) => report.review_id === review.id)
            .map((report) => (
              <p key={report.id}>Report · {report.note}</p>
            ))}
          <label>
            Moderation reason
            <textarea name="reason" minLength={10} maxLength={1000} required />
          </label>
          <div className="journey-actions">
            {review.state === "pending" && (
              <button
                className="button"
                value="published"
                disabled={mutation.pending}
              >
                Publish review
              </button>
            )}
            <button
              className="outline"
              value="hidden"
              disabled={mutation.pending}
            >
              Hide review
            </button>
          </div>
        </form>
      ))}
      {mutation.feedback}
    </section>
  );
}
