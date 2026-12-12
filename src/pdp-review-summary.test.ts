import { expect, test } from "vitest";
import { reviewBreakdown, splitReviewPage } from "./pdp-review-summary";

test("keeps all five star buckets and rounds percentages without dividing by zero",()=>{
  expect(reviewBreakdown({review_count:0,average_rating:null,star_counts:[0,0,0,0,0]}))
    .toEqual([5,4,3,2,1].map(rating=>({rating,count:0,percent:0})));
  const rows=reviewBreakdown({review_count:16,average_rating:3.7,star_counts:[1,12,1,1,1]});
  expect(rows).toEqual([
    {rating:5,count:1,percent:6},{rating:4,count:12,percent:75},{rating:3,count:1,percent:6},
    {rating:2,count:1,percent:6},{rating:1,count:1,percent:6},
  ]);
  expect(rows.reduce((total,row)=>total+row.count,0)).toBe(16);
});

test("uses the last displayed record as the next cursor and never appends the lookahead",()=>{
  const entries=Array.from({length:11},(_,index)=>({
    id:String(index),created_at:"2026-12-12T00:00:00Z",rating:4,body:"A verified review",purchased_variant:null,
  }));
  expect(splitReviewPage(entries)).toEqual({items:entries.slice(0,10),next:{id:"9",created_at:entries[9].created_at}});
  expect(splitReviewPage(entries.slice(0,10)).next).toBeUndefined();
});
