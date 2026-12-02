# Sourcing brief revisions

The project stores immutable published brief snapshots. The initial requirement is v1. A buyer can save a private draft, compare the visible fields, and explicitly publish a new version. Publication preserves the original snapshot and updates the RFQ projection, recipients and notifications in one transaction.

The additive migration takes v1 from the pre-existing RFQ commercial fields, which the previous application did not edit after submission. Existing quote revisions retain their original terms and reference that baseline. New managed projects and previously submitted projects that publish a revision can be reopened on another device. A legacy project with a private server draft can also be reopened. The current requirement title is the fallback project name on a device without the local project name.

Publication is blocked after preferred quote selection, supplier-confirmed terms, a sample commitment or an order. Change requests after a commitment continue in the existing supplier conversation. Demo Mode can save illustrative versions in the browser and shows differences without communicating with suppliers.

See [maker acknowledgement](MAKER-ACKNOWLEDGEMENT.md) and [quote version safety](QUOTE-BRIEF-VERSION-SAFETY.md).
