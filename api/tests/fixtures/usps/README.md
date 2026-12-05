# USPS recorded fixtures

These JSON files follow the official Tracking v3 *Single Request - Detail* response
shape published in [USPS/api-examples](https://github.com/USPS/api-examples) (status,
statusCategory, statusSummary, trackingEvents[].eventType, eventTimestamp, eventCity,
eventState, eventZIP, eventCode). OAuth follows the official client-credentials token
response (access_token, token_type, expires_in).

Tracking numbers and locations are samples from that documentation, not live packages.
