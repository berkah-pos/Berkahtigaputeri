#!/usr/bin/env python3
"""Trusted workflow_run aggregator for path-aware BERKAH POS PR checks."""
from __future__ import annotations
import fnmatch
import json
import os
import sys
import time
import unittest
import urllib.error
import urllib.request
from typing import Any

CONTEXT = "BERKAH POS Required CI Gate"
BASE = "main"
API_VERSION = "2022-11-28"

POLICY: dict[str, list[dict[str, Any]]] = {
    "berkah-pos/btp": [
        {"name": "Required CI Gate Signal", "path": ".github/workflows/required-ci-gate-signal.yml", "always": True},
        {"name": "Android CI", "path": ".github/workflows/android-ci.yml", "patterns": [
            "app/**", "gradle/**", "scripts/**", "docs/store-assets/**", "AGENTS.md",
            ".github/allowed-actions.txt", ".github/scripts/**", ".github/workflows/**",
            "build.gradle.kts", "settings.gradle.kts", "gradle.properties",
        ]},
        {"name": "POS and Room v1 to v8 Instrumentation Tests", "path": ".github/workflows/room-migration-tests.yml", "patterns": [
            "app/src/main/java/id/berkahtigaputeri/basicpos/data/local/**",
            "app/src/main/java/id/berkahtigaputeri/basicpos/data/repository/**",
            "app/src/main/java/id/berkahtigaputeri/basicpos/domain/model/**",
            "app/src/main/java/id/berkahtigaputeri/basicpos/domain/repository/**",
            "app/src/main/java/id/berkahtigaputeri/basicpos/navigation/**",
            "app/src/main/java/id/berkahtigaputeri/basicpos/ui/**",
            "app/src/main/java/id/berkahtigaputeri/basicpos/BerkahPosApplication.kt",
            "app/src/main/java/id/berkahtigaputeri/basicpos/data/preferences/**",
            "app/src/androidTest/**", "app/schemas/**", "app/build.gradle.kts",
            "gradle/libs.versions.toml", ".github/workflows/room-migration-tests.yml",
        ]},
        {"name": "CI Admission Check", "path": ".github/workflows/ci-admission-check.yml", "patterns": [
            ".github/workflows/**", ".github/allowed-actions.txt",
            ".github/scripts/check-actions-security.py", "AGENTS.md",
        ]},
        {"name": "Android PR Repair Worker Tests", "path": ".github/workflows/android-pr-repair-worker-tests.yml", "patterns": [
            "tools/android-pr-repair-worker/**", "docs/ANDROID_PR_REPAIR_WORKER.md",
            ".github/workflows/android-pr-repair-worker-tests.yml",
        ]},
        {"name": "Owner-approved historical artifact cleanup", "path": ".github/workflows/prune-historical-artifacts.yml", "patterns": [
            ".github/workflows/prune-historical-artifacts.yml",
            "scripts/prune_historical_artifacts.py",
            "scripts/historical-artifact-manifest.json",
        ]},
    ],
    "berkah-pos/Berkahtigaputeri": [
        {"name": "Pull request website validation", "path": ".github/workflows/pull-request-check.yml", "always": True},
        {"name": "Website CI", "path": ".github/workflows/website.yml", "always": True},
        {"name": "Child 07 acceptance matrix validation", "path": ".github/workflows/child-07-acceptance-validation.yml", "patterns": [
            "docs/CHILD-07-ACCEPTANCE-MATRIX.json", "docs/CHILD-07-ACCEPTANCE-REPORT.md",
            "scripts/validate-child07-acceptance.mjs", ".github/workflows/child-07-acceptance-validation.yml",
        ]},
        {"name": "Owner-approved historical artifact cleanup", "path": ".github/workflows/prune-historical-artifacts.yml", "patterns": [
            ".github/workflows/prune-historical-artifacts.yml", "scripts/prune_historical_artifacts.py",
            "scripts/historical-artifact-manifest.json",
        ]},
        {"name": "Attribute content/v2 fingerprint — Worker candidates 79 and 80 (dry-run only)", "path": ".github/workflows/worker-content-fingerprint-v79-v80.yml", "patterns": [
            ".github/workflows/worker-content-fingerprint-v79-v80.yml", ".github/allowed-actions.txt",
        ]},
        {"name": "Worker 76 content-byte rebuild (dry-run only)", "path": ".github/workflows/worker76-content-byte-rebuild.yml", "patterns": [
            ".github/workflows/worker76-content-byte-rebuild.yml", ".github/allowed-actions.txt",
        ]},
    ],
}


def api(method: str, path: str, data: dict[str, Any] | None = None) -> Any:
    token = os.environ.get("GH_TOKEN", "")
    if not token:
        raise RuntimeError("GH_TOKEN is missing.")
    root = os.environ.get("GITHUB_API_URL", "https://api.github.com").rstrip("/")
    body = None if data is None else json.dumps(data).encode()
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + token,
        "X-GitHub-Api-Version": API_VERSION,
        "User-Agent": "berkah-pos-required-ci-gate",
    }
    if body is not None:
        headers["Content-Type"] = "application/json"
    for attempt in range(5):
        req = urllib.request.Request(root + path, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=25) as response:
                raw = response.read()
                return json.loads(raw.decode()) if raw else {}
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode(errors="replace")[:1200]
            retry = exc.code in {429, 500, 502, 503, 504}
            if exc.code == 403 and exc.headers.get("X-RateLimit-Remaining") == "0":
                retry = True
            if retry and attempt < 4:
                time.sleep(min(2 ** attempt, 20))
                continue
            raise RuntimeError(f"GitHub API {method} {path}: HTTP {exc.code}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt < 4:
                time.sleep(min(2 ** attempt, 20))
                continue
            raise RuntimeError(f"GitHub API request failed: {exc}") from exc
    raise RuntimeError("GitHub API retry budget exhausted.")


def expected_checks(repo: str, branch: str, files: list[str], all_paths: bool = False) -> list[dict[str, Any]]:
    if repo not in POLICY:
        raise RuntimeError(f"No CI gate policy is defined for {repo}.")
    selected = []
    for item in POLICY[repo]:
        if item.get("always") or all_paths or any(
            fnmatch.fnmatchcase(path, pattern)
            for path in files
            for pattern in item.get("patterns", [])
        ):
            selected.append(item)
    if repo == "berkah-pos/btp" and branch == "maintenance/dependency-verification-refresh":
        selected.append({
            "name": "Dependency Verification Metadata Refresh",
            "path": ".github/workflows/dependency-verification-refresh.yml",
        })
    return selected


def associated_pr_numbers(run: dict[str, Any]) -> set[int]:
    # A workflow_run can finish after the PR head has advanced. Its associated
    # PR number still identifies the PR; the caller must then compare the live
    # PR head SHA and ignore stale events before publishing any status.
    return {
        int(p["number"])
        for p in (run.get("pull_requests") or [])
        if p.get("number") is not None
    }


def resolve_pr(repo: str, run: dict[str, Any], sha: str) -> int:
    numbers = associated_pr_numbers(run)
    if len(numbers) == 1:
        return next(iter(numbers))
    if len(numbers) > 1:
        raise RuntimeError("Workflow run references multiple PRs; refusing ambiguous status.")
    prs = api("GET", f"/repos/{repo}/commits/{sha}/pulls?per_page=100")
    matches = [
        p for p in prs
        if p.get("state") == "open" and p.get("base", {}).get("ref") == BASE
        and p.get("head", {}).get("sha") == sha
    ]
    if len(matches) != 1:
        raise RuntimeError("Could not uniquely resolve the open main-targeting PR.")
    return int(matches[0]["number"])


def changed_files(repo: str, number: int) -> tuple[list[str], bool]:
    pr = api("GET", f"/repos/{repo}/pulls/{number}")
    truncated = int(pr.get("changed_files") or 0) > 300
    files: list[str] = []
    for page in range(1, 5):
        batch = api("GET", f"/repos/{repo}/pulls/{number}/files?per_page=100&page={page}")
        if not isinstance(batch, list):
            raise RuntimeError("Unexpected response from PR changed-files API.")
        for item in batch:
            if item.get("filename"):
                files.append(item["filename"])
            if item.get("previous_filename"):
                files.append(item["previous_filename"])
        if len(batch) < 100:
            break
    return sorted(set(files)), truncated


def run_path(run: dict[str, Any]) -> str:
    return str(run.get("path", "")).split("@", 1)[0]


def related_to_pr(run: dict[str, Any], sha: str, branch: str, number: int) -> bool:
    if run.get("event") != "pull_request" or run.get("head_sha") != sha:
        return False
    if run.get("head_branch") != branch:
        return False
    related = run.get("pull_requests") or []
    return not related or any(int(p.get("number", -1)) == number for p in related)


def all_runs(repo: str, sha: str) -> list[dict[str, Any]]:
    found = []
    for page in range(1, 6):
        result = api("GET", f"/repos/{repo}/actions/runs?head_sha={sha}&event=pull_request&per_page=100&page={page}")
        batch = result.get("workflow_runs", [])
        found.extend(batch)
        if len(batch) < 100:
            break
    return found


def evaluate(expected: list[dict[str, Any]], found: dict[str, dict[str, Any] | None]) -> tuple[str, str]:
    failures, waiting = [], []
    passed = 0
    for item in expected:
        run = found.get(item["path"])
        if run is None:
            waiting.append(item["name"] + " (not reported)")
        elif run.get("status") != "completed":
            waiting.append(item["name"] + " (" + str(run.get("status") or "pending") + ")")
        elif run.get("conclusion") == "action_required":
            waiting.append(item["name"] + " (approval required)")
        elif run.get("conclusion") == "success":
            passed += 1
        else:
            failures.append(item["name"] + " (" + str(run.get("conclusion") or "unknown") + ")")
    if failures:
        return "failure", ("Failed: " + "; ".join(failures))[:140]
    if waiting:
        return "pending", ("Waiting: " + "; ".join(waiting))[:140]
    return "success", f"All {passed} applicable CI workflows passed."


def publish(repo: str, sha: str, state: str, description: str) -> None:
    target = (
        os.environ.get("GITHUB_SERVER_URL", "https://github.com").rstrip("/")
        + "/" + repo + "/actions/runs/" + os.environ.get("GITHUB_RUN_ID", "")
    )
    api("POST", f"/repos/{repo}/statuses/{sha}", {
        "state": state, "context": CONTEXT,
        "description": description[:140], "target_url": target,
    })


def main() -> int:
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    with open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8") as f:
        event = json.load(f)
    run = event.get("workflow_run") or {}
    if run.get("event") != "pull_request":
        print("Ignoring non-PR workflow_run event; no status written.")
        return 0

    sha = str(run.get("head_sha") or "")
    branch = str(run.get("head_branch") or "")
    if len(sha) != 40 or not branch:
        raise RuntimeError("Missing or invalid PR head SHA/branch.")

    number = resolve_pr(repo, run, sha)
    pr = api("GET", f"/repos/{repo}/pulls/{number}")
    if pr.get("state") != "open" or pr.get("base", {}).get("ref") != BASE:
        print("PR is closed or no longer targets main; no status written.")
        return 0
    if pr.get("head", {}).get("sha") != sha:
        print("PR head advanced; ignoring stale workflow_run event.")
        return 0
    if pr.get("head", {}).get("ref") != branch:
        raise RuntimeError("PR branch does not match workflow_run head branch.")

    files, truncated = changed_files(repo, number)
    expected = expected_checks(repo, branch, files, all_paths=truncated)
    if not expected:
        raise RuntimeError("No applicable PR checks found; refusing an accidental pass.")

    runs = all_runs(repo, sha)
    runs.append(run)
    selected: dict[str, dict[str, Any] | None] = {}
    for item in expected:
        candidates = [
            r for r in runs
            if run_path(r) == item["path"] and r.get("name") == item["name"]
            and related_to_pr(r, sha, branch, number)
        ]
        selected[item["path"]] = max(
            candidates,
            key=lambda r: (
                int(r.get("run_number") or 0), int(r.get("run_attempt") or 1),
                str(r.get("updated_at") or ""),
            ),
            default=None,
        )

    state, description = evaluate(expected, selected)
    publish(repo, sha, state, description)
    print(f"Published {CONTEXT}={state} for PR #{number}, head {sha[:12]}: {description}")
    for item in expected:
        current = selected[item["path"]]
        outcome = "NOT_REPORTED" if current is None else f"{current.get('status')}/{current.get('conclusion')}"
        print(f"- {item['name']}: {outcome}")
    return 0


class GateTests(unittest.TestCase):
    def test_btp_docs_only_requires_signal(self):
        names = {x["name"] for x in expected_checks("berkah-pos/btp", "docs/readme", ["README.md"])}
        self.assertEqual(names, {"Required CI Gate Signal"})

    def test_btp_ui_change_requires_android_and_room(self):
        names = {x["name"] for x in expected_checks(
            "berkah-pos/btp", "fix/dashboard",
            ["app/src/main/java/id/berkahtigaputeri/basicpos/ui/DashboardScreen.kt"]
        )}
        self.assertEqual(names, {
            "Required CI Gate Signal", "Android CI",
            "POS and Room v1 to v8 Instrumentation Tests",
        })

    def test_btp_workflow_change_requires_android_and_admission(self):
        names = {x["name"] for x in expected_checks(
            "berkah-pos/btp", "security/gate", [".github/workflows/android-ci.yml"]
        )}
        self.assertIn("Android CI", names)
        self.assertIn("CI Admission Check", names)
        self.assertNotIn("POS and Room v1 to v8 Instrumentation Tests", names)

    def test_dependency_refresh_is_maintenance_branch_only(self):
        normal = {x["name"] for x in expected_checks("berkah-pos/btp", "feature/x", ["README.md"])}
        special = {x["name"] for x in expected_checks(
            "berkah-pos/btp", "maintenance/dependency-verification-refresh", ["README.md"]
        )}
        self.assertNotIn("Dependency Verification Metadata Refresh", normal)
        self.assertIn("Dependency Verification Metadata Refresh", special)

    def test_website_always_requires_both_pr_validators(self):
        names = {x["name"] for x in expected_checks(
            "berkah-pos/Berkahtigaputeri", "docs/change", ["README.md"]
        )}
        self.assertEqual(names, {"Pull request website validation", "Website CI"})

    def test_website_child07_file_is_applicable(self):
        names = {x["name"] for x in expected_checks(
            "berkah-pos/Berkahtigaputeri", "docs/child07",
            ["docs/CHILD-07-ACCEPTANCE-MATRIX.json"]
        )}
        self.assertIn("Child 07 acceptance matrix validation", names)

    def test_stale_workflow_run_keeps_associated_pr_identity(self):
        event = {
            "pull_requests": [
                {"number": 57, "head": {"sha": "newer-head-sha"}}
            ]
        }
        self.assertEqual(associated_pr_numbers(event), {57})

    def test_failure_never_passes_and_missing_is_pending(self):
        item = [{"name": "Android CI", "path": "android-ci.yml"}]
        self.assertEqual(evaluate(item, {})[0], "pending")
        self.assertEqual(evaluate(item, {
            "android-ci.yml": {"status": "completed", "conclusion": "failure"}
        })[0], "failure")

    def test_success_requires_every_applicable_workflow(self):
        item = [{"name": "A", "path": "a"}, {"name": "B", "path": "b"}]
        self.assertEqual(evaluate(item, {
            "a": {"status": "completed", "conclusion": "success"},
            "b": {"status": "completed", "conclusion": "success"},
        })[0], "success")
        self.assertEqual(evaluate(item, {
            "a": {"status": "completed", "conclusion": "success"},
            "b": {"status": "completed", "conclusion": "skipped"},
        })[0], "failure")


if __name__ == "__main__":
    if len(sys.argv) == 2 and sys.argv[1] == "--self-test":
        result = unittest.TextTestRunner(verbosity=2).run(
            unittest.defaultTestLoader.loadTestsFromTestCase(GateTests)
        )
        raise SystemExit(0 if result.wasSuccessful() else 1)
    raise SystemExit(main())
