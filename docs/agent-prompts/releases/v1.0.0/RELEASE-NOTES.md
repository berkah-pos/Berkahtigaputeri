# Release notes — v1.0.0

**Date:** 24 December 2026  
**Type:** prompt/documentation release, not an Android application release.

## Added

- Mandatory agent startup prompt and nine focused engineering/documentation prompts.
- Cross-chat evidence reconciliation aligned to Issue #134.
- Workstreams for dependency mapping, Worker/D1 contracts, Android offline-first quality, Admin observability, dependency/CI security, Child 07 evidence, Application ID source audit, and Indonesian product documentation.

## Corrected

- Four owner-confirmed completed workstreams must only be reconciled to original evidence, never rerun.
- Open readiness PR #133 remains valid evidence and must not be duplicated or merged without owner review.
- Candidate Application ID in Gradle does not establish store reservation.
- A skipped signed-candidate job is not a release PASS.

## Explicitly excluded

Google Play account/payment actions, signing and APK/AAB publication, Worker metadata mutation/promotion, Production operations, live payment/email, staging redeployment, key operations, and physical-device acceptance.

## Historical note

The v1.0.0 wording treated Play publication as deferred. v1.1.0 changes the business distribution decision to no Google Play publication and direct signed APK distribution through approved Indonesian social-commerce channels.
