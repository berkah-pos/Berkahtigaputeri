# Release notes — v1.1.0

**Date:** 24 December 2026  
**Type:** prompt/documentation release, not an Android application release.

## Distribution decision

- Google Play publication is removed from the BERKAH POS distribution plan.
- No Google Play Console account, fee, listing, submission, or Play Billing work is required by this project plan.
- Promotion and sales are through company-approved Indonesian social-commerce channels.
- The canonical customer binary is a signed APK served from company-controlled HTTPS hosting.

## Technical release model

- Customer deliverable: signed APK, not AAB.
- Application ID and signing-certificate continuity are mandatory for updates.
- `versionCode` is allocated through a reviewed monotonic internal release ledger, not Play Console history or CI run numbers.
- Social channels are sales/contact routes; canonical APK and release metadata remain on company HTTPS hosting.
- Android Developer Verification is a separate, time-sensitive policy gate.

## Prompts

All 00–09 prompts were revised to the no-Play direct-APK strategy. Prompt 10 adds Indonesian social-commerce order-to-download documentation. Prompt 11 adds Android Developer Verification policy research for Indonesia.

## Guardrails

No account, payment, identity verification, signing, APK publishing/hosting, Worker Production change, traffic change, live payment/email, staging, restore, key operation, or device execution is authorized by this prompt release.
