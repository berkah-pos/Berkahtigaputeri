# Phase 09.2 — Manual Accessibility and Authorization Boundary Checklist

**Page:** `/admin/perangkat/`  
**Source:** `src/pages/admin/perangkat.astro`  
**Automated source coverage:** `tests/admin-device-registry-accessibility.test.mjs`  
**Status:** Source checks documented; human browser and assistive-technology checks remain outstanding.

## 1. Verified from source and regression assertions

- [x] The page declares Indonesian document language (`lang="id"`), a page title, one primary heading, and named login/registry sections.
- [x] Login fields have explicit labels; merchant/store selectors and registry controls have associated labels or accessible names.
- [x] Visible status text is excluded from live announcements; a separate polite status region and assertive error region announce concise messages.
- [x] Large registry and audit output containers are not wholesale live regions.
- [x] Visible keyboard focus styling is defined for controls and programmatic heading focus targets.
- [x] Focus is moved to stable headings after the relevant login, context, registry, and restricted-account transitions.
- [x] The restricted tenant-account state has a labelled section, focusable heading, visible explanation, and logout action.
- [x] The tenant-account state does not render the device registry or audit UI. It explains that on-demand read-through from the installed app is not yet implemented and that no operational data is uploaded, synchronized, or stored by the website.
- [x] The source maintains responsive CSS breakpoints and wrapping for narrow screens, long device labels, metadata, and action groups.
- [x] Expired invitation state is cleared from the visible session state and the QR element is emptied by the existing expiry handler.
- [x] Destructive actions use explicit confirmation prompts; server mutations remain independently authorization-gated.

## 2. Human verification required — do not mark complete from source assertions

- [ ] Keyboard-only: complete the page without a pointer, including login, selects, all buttons, confirmation prompts, and logout.
- [ ] Focus sequence: confirm tab order follows visual and reading order; confirm no keyboard trap and no unexpected focus loss after store switching or asynchronous refresh.
- [ ] Screen reader: verify landmarks, headings, labels, help/error context, status transitions, and the restricted-account explanation with an actual screen reader.
- [ ] Live announcements: verify ordinary success/loading announcements are not repeated excessively and errors are announced assertively without duplicate speech.
- [ ] Mobile: operate the page at narrow viewport widths and on a touch device; verify there is no clipped action, unusable horizontal scroll, or overlapping content.
- [ ] Contrast: inspect actual rendered text, state labels, focus indicator, and disabled controls with a contrast checker against the rendered colors.
- [ ] Touch targets: verify practical target dimensions and spacing on an actual device.
- [ ] Long text: verify long Indonesian labels, long device names, device identifier suffixes, status messages, and expiry timestamps wrap without hiding essential controls.
- [ ] Confirmation flows: verify a keyboard and screen-reader user can understand the exact device/store affected by destructive actions before confirming.
- [ ] Context clearing: verify changing merchant/store context removes stale device, audit, authority-target, and invitation material from the previous context.
- [ ] Invitation expiry: verify the QR and one-time invitation information disappear after expiry and do not reappear after tab visibility/focus changes.

## 3. Authorization-specific verification

- [x] A non-`PLATFORM_ADMIN` account is routed to the restricted-account page rather than the device registry.
- [x] The API independently denies tenant accounts access to merchant enumeration, store metadata, device registry, audit, tenant/store creation, and device/authority actions.
- [x] Store Owner and Store Manager authorization is limited in the action allow-list to `READ_INVENTORY` and `READ_TRANSACTIONS`.
- [x] A restricted account with zero or more than one tenant membership fails closed.
- [ ] Human verification of the rendered restricted state and logout flow on a real browser remains outstanding.

## 4. Limits

These checks are not a substitute for actual browser, screen-reader, and touch-device verification. No Playwright, Puppeteer, Selenium, WebDriver, CDP, browser agent, screenshot script, or GUI automation is authorized or used for this checklist.

The current branch reserves the two read authorization scopes but does not yet implement the on-demand app-to-browser request/response transport. The installed app remains the operational data authority. The website must not add operational data tables, synchronization, replication, caching, or persistent response storage.

The checklist records the evidence available from source and automated assertions as of this branch revision. It must be revisited after human verification and after implementation of the separate on-demand app read-through interface.
