# Quote and brief version safety

Brief versions are buyer requirement revisions. Quote revisions remain the maker's independent commercial sequence. A received quote keeps its exact brief revision and stays in history when it becomes outdated. A managed-project quote editor binds the version the maker opened. Existing legacy v1 conversations retain their original submission contract until a new brief is published.

After a brief changes, the maker reviews and acknowledges it before explicitly applying the current version to retained editor inputs. The server validates the quote version in the existing submission transaction. Database guards reject stale quote selection, project decisions, supplier term confirmation, sample requests and order creation. Existing contracts and order snapshots are preserved.

The RFQ and subsidiary thread locks serialize publication with existing quote and commitment actions. Identical content retried with the same publication key returns the existing version. A different payload with the same key is rejected. Stale base versions require a renewed review. Disposable CI covers version binding, retries, ownership, acknowledgement and stale quote protection.
