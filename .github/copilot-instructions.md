# Mandatory repository instructions

Before any task, read the complete root `AGENTS.md`. It is the authoritative, owner-approved operating prompt for this repository and covers security, branch protection, GitHub Actions, free standard hosted runners, artifact retention/storage, secrets, QA/release handling, product architecture, and the absolute no-browser-automation requirement.

**Never use browser automation.** Do not use browser-control/computer-use tools, Playwright, Puppeteer, Selenium, Cypress browser driving, headless Chrome/Chromium, or delegate browser automation to another agent. Use GitHub/Cloudflare APIs, approved connectors, Git/CLI, and non-browser tests instead. Do not claim browser/visual verification unless it was actually performed without browser automation.

Do not inspect-and-edit selectively: read `AGENTS.md` first, then the relevant README, workflow, and architecture documents. If you cannot access `AGENTS.md`, stop before making changes. Follow its branch/PR process and preserve all runner, CI, artifact, and product invariants.


**Browser automation is prohibited.** Read the complete root AGENTS.md before any repository work. Use authorized GitHub APIs, Git CLI, official CLI tools, or documented service APIs only. If an operation cannot be completed without browser automation, stop and report the limitation.
