# Prompt 06 — Dependency, CI, and non-Play release supply-chain audit

**Audit date:** 24 December 2026 (WIB)  
**Website/Worker main:** `36411c9ea0002f8ae8bceed5fd2b7f2578b5e72a`  
**Android main:** `c7a4201f7296134343edccfc70d7fc3ade21e76e`  
**Scope:** source, lockfile, workflow, dependency-verification, and CI evidence only. No dependency update, deployment, signing dispatch, artifact publication, Production operation, or repository/org setting change was performed.

## Executive result

**NO CHANGE REQUIRED** for the reviewed dependency and CI source. Current main CI is green in both repositories. The existing Astro major and Android dependency-verification baseline were preserved. No forced dependency upgrade or package-manager replacement is justified by the reviewed evidence.

## Website / Astro

| Item | Current source | Result |
|---|---|---|
| Package manager | npm; committed `package-lock.json`, lockfileVersion 3 | Preserved |
| Astro | `package.json` and lock root pin `astro: 7.5.3` | No downgrade or major migration |
| Lock integrity | package-lock blob `5e06319b5e5d40d2935c2fadabb74f18a003632d` | Current lockfile reviewed |
| Node floor | `>=22.23.4`; workflow checks runner Node against `.nvmrc` | Explicit |
| Dependency updates | Dependabot weekly npm + GitHub Actions; grouped Astro/Vite/esbuild; max 5 open PRs per ecosystem | Existing update path retained |
| CI | [Website CI #597](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51556319911) on current main | SUCCESS |
| CI job | [Static website job 159340312874](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51556319911/job/159340312874) | SUCCESS |

The current Website CI job explicitly passed:
- GitHub Actions security-policy validation;
- Node/npm version check;
- `npm ci --no-audit --no-fund` using the committed lockfile;
- `npm audit --audit-level=high`;
- Astro static build; and
- production-output validation (`npm run check:site`, including site, contrast, acceptance and Worker tests).

No lockfile regeneration or dependency changes were needed. The current Astro 7.5.3 dependency remains on its existing major; no downgrade was introduced.

## Android / Gradle

| Item | Current source | Result |
|---|---|---|
| Toolchain | JDK 17; Gradle 9.7.0; AGP 9.3.1; Kotlin 2.4.21 | Preserved |
| Version catalog | `gradle/libs.versions.toml` blob `c487e959cf08cd4620f4d57d207c0948f24f3849` | Reviewed |
| Wrapper distribution | Gradle 9.7.0 with committed distribution SHA-256 | Pinned |
| Dependency verification | `gradle/verification-metadata.xml` blob `f372a0bc812a1e6d9710136476a3340a892cc645` (279,912 bytes) | Preserved; strict mode |
| CI | [Android CI #1194](https://github.com/berkah-pos/btp/actions/runs/51553430586) on current main | SUCCESS |

Android CI #1194 passed unit tests/lint/release-bundle checks and the separate clean strict dependency-verification job. The signed direct-APK candidate job and Room schema-baseline write job were **SKIPPED**, not PASS. The unsigned AAB quality artifact is not a customer release.

No Gradle verification metadata refresh was dispatched and no checksum was regenerated. Existing strict verification remains the gate.

## GitHub Actions and artifact controls

Reviewed current Website CI / PR workflow and Android CI / QA / dependency-refresh workflow source:

- Workflow permissions are read-only (`contents: read`) for the reviewed CI jobs.
- Checkout actions use full commit-SHA pins and `persist-credentials: false`.
- Website CI and Android CI execute the repository Actions security-policy guard.
- Workflows define concurrency controls and job timeouts.
- Android QA/release candidate artifacts have explicit short retention (QA: 7 days; bootstrap signed candidate: 1 day; standard candidate: 7 days; failure diagnostics: 1 day).
- Website validation does not upload a customer binary.
- Public GitHub Actions artifacts are temporary evidence only; they are not the permanent customer download channel.
- Customer delivery remains the owner-approved company-controlled HTTPS direct-APK process. No Play Console, Play Store, Play Billing, or AAB submission path is required.

No organization/repository settings, Actions policy, secrets, environments, reviewers, visibility, billing, or runner class were changed.

## Security-alert visibility limitation

The repository Dependabot configuration was reviewed and the live CI `npm audit` step passed. The connected GitHub read surface did not expose the repository Dependabot-alerts endpoint, so this audit does **not** claim that the open security-alert count is zero. An authorized owner can inspect the repository Security / Dependabot alerts view without changing settings or rerunning builds.

## Conclusion and next action

- Website dependency/CI gate: **PASS** on current main.
- Android dependency-verification/CI gate: **PASS** on current main.
- Signed APK build/publication: **NOT PERFORMED**; Android CI signed candidate job was SKIPPED.
- Production / Worker deployment / traffic: **NOT TOUCHED**.
- Dependency source changes: **NONE REQUIRED**.

Reopen this audit only if Dependabot reports a concrete advisory, a lockfile update is proposed, the supported Astro major changes, Gradle verification metadata changes, or CI security controls regress.
