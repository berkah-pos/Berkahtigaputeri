# Required CI ruleset canary — 28 December 2026

**Purpose:** verify that the Website repository's active `main` ruleset enforces the source-bound
`BERKAH POS Required CI Gate` context from GitHub Actions integration `15368`.

This file is a temporary, documentation-only canary for an unmerged pull request. It does not
change the website, licensing Worker, D1, payment, email, deployment configuration, or product
claims. Cloudflare Pages may create its normal pull-request preview; this PR must never be merged
as a production change.

**Expected evidence:**
- The Website PR validation and Website CI workflows evaluate this exact PR head.
- The trusted aggregate publishes `BERKAH POS Required CI Gate` for the exact head.
- The commit status source is GitHub Actions (integration ID `15368`).
- The PR remains unmerged; it is closed after the status and merge-blocking behavior are captured.

**Canonical tracker:** https://github.com/berkah-pos/Berkahtigaputeri/issues/134

**Merge decision:** DO NOT MERGE — temporary security-control canary only.
