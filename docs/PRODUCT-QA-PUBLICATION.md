# Product Q&A publication

In Seller Studio, choose the active business and open **Questions**. Catalogue members can read and reply for their business. Owners and managers prepare and approve public wording. A private reply remains visible to the buyer even when the public answer has different wording.

Write a general public question and a factual public answer. Choose current variant, all variants when the business owns the product, or the original seller offer. Save the draft, read the stored preview, confirm the review checklist, then approve. Correct an answer by drafting and approving a new revision. Hide stops showing an answer publicly while preserving history.

Migration `20261206132620_product_qa.sql` separates private submissions from approved public records. RLS limits question reads to the buyer, authorised targeted business, or operator. Seller draft access uses a scoped inbox RPC. Public reads check current product, variant, business and offer eligibility. Version checks and a private audit trail protect publication changes. Contact-pattern checks supplement the seller's review.
