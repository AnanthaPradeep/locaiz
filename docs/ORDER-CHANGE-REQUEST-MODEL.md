# Order change request model

The migration adds participant-readable requests, immutable maker proposal revisions and immutable accepted amendments. A partial unique index allows one open request per order. Request and proposal retry keys are unique in their scopes. Each acceptance is tied to one exact proposal revision and a single amendment.

The request captures its effective starting quantity, recorded progress and ready date. The published proposal records full proposed terms, signed minor-unit cost, original currency, charge treatment and its production and order basis. Clarifications and decline reasons live in the existing conversation.
