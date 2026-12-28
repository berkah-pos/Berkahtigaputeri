#!/usr/bin/env python3
"""Static security gate for BERKAH POS GitHub Actions workflows."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
ALLOWLIST_FILE = ROOT / ".github" / "allowed-actions.txt"
SHA_RE = re.compile(r"^[0-9a-fA-F]{40}$")

EXPECTED_JOB_WRITES = {
    ".github/workflows/android-ci.yml": {
        "commit-barcode-dependency-baseline": {"contents": "write"},
        "dependency-baseline": {"contents": "write"},
    },
    ".github/workflows/cleanup-historical-artifacts.yml": {
        "cleanup": {"actions": "write"},
    },
    ".github/workflows/prune-historical-artifacts.yml": {
        "prune-historical-artifacts": {"actions": "write"},
    },
    ".github/workflows/required-ci-gate.yml": {
        "publish-required-ci-status": {"statuses": "write"},
    },
    ".github/workflows/required-ci-gate.yml": {
        "publish-required-ci-status": {"statuses": "write"},
    },
    ".github/workflows/worker-version-release.yml": {
        "upload-candidate": {"contents": "write"},
    },
}
CHECKOUT_PERSISTENCE_EXCEPTIONS = {
    ".github/workflows/android-ci.yml": {
        "commit-barcode-dependency-baseline",
        "dependency-baseline",
    },
}


def fail(errors: list[str], path: Path, message: str) -> None:
    errors.append(f"{path.relative_to(ROOT)}: {message}")


def parse_permission_map(
    lines: list[str], start: int, parent_indent: int, path: Path, errors: list[str]
) -> dict[str, str]:
    result: dict[str, str] = {}
    remainder = lines[start].split("permissions:", 1)[1].strip()
    if remainder:
        fail(errors, path, f"inline permissions syntax is not allowed: {remainder}")
        return result

    for index in range(start + 1, len(lines)):
        line = lines[index]
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        if indent <= parent_indent:
            break
        if indent != parent_indent + 2:
            continue
        match = re.match(
            r"^\s+([A-Za-z0-9_-]+):\s*(read|write|none)\s*(?:#.*)?$", line
        )
        if not match:
            fail(errors, path, f"unrecognized permissions entry at line {index + 1}")
            continue
        result[match.group(1)] = match.group(2)
    return result


def get_jobs(lines: list[str]) -> list[tuple[str, int, int]]:
    try:
        jobs_index = lines.index("jobs:")
    except ValueError:
        return []
    headers: list[tuple[str, int]] = []
    for index in range(jobs_index + 1, len(lines)):
        line = lines[index]
        if line and not line.startswith(" "):
            break
        match = re.match(r"^  ([A-Za-z0-9_-]+):\s*$", line)
        if match:
            headers.append((match.group(1), index))
    jobs: list[tuple[str, int, int]] = []
    for position, (job_id, start) in enumerate(headers):
        end = headers[position + 1][1] if position + 1 < len(headers) else len(lines)
        jobs.append((job_id, start, end))
    return jobs


def check_workflow(path: Path, allowed_actions: set[str], errors: list[str]) -> None:
    relative = path.relative_to(ROOT).as_posix()
    lines = path.read_text(encoding="utf-8").splitlines()
    source = "\n".join(lines)
    jobs = get_jobs(lines)

    if re.search(r"^\s*pull_request_target\s*:", source, re.MULTILINE):
        fail(errors, path, "pull_request_target is prohibited; use the safe pull_request event")

    root_permission_indexes = [
        i for i, line in enumerate(lines) if re.match(r"^permissions:\s*$", line)
    ]
    if len(root_permission_indexes) != 1:
        fail(errors, path, "must declare exactly one top-level read-only permissions block")
    else:
        root_permissions = parse_permission_map(
            lines, root_permission_indexes[0], 0, path, errors
        )
        if any(value not in {"read", "none"} for value in root_permissions.values()):
            fail(errors, path, f"workflow-level permissions must be read-only; found {root_permissions}")

    actual_writes: dict[str, dict[str, str]] = {}
    job_texts: dict[str, str] = {}
    for job_id, start, end in jobs:
        block = "\n".join(lines[start:end])
        job_texts[job_id] = block
        permission_indexes = [
            i for i in range(start, end)
            if re.match(r"^    permissions:\s*$", lines[i])
        ]
        if len(permission_indexes) > 1:
            fail(errors, path, f"job {job_id} has multiple permissions blocks")
        job_permissions: dict[str, str] = {}
        if permission_indexes:
            job_permissions = parse_permission_map(
                lines, permission_indexes[0], 4, path, errors
            )
        writes = {key: value for key, value in job_permissions.items() if value == "write"}
        if writes:
            actual_writes[job_id] = writes

    expected_writes = EXPECTED_JOB_WRITES.get(relative, {})
    for job_id in set(actual_writes) | set(expected_writes):
        actual = actual_writes.get(job_id, {})
        expected = expected_writes.get(job_id, {})
        if actual != expected:
            fail(
                errors,
                path,
                f"job {job_id} write scopes must be {expected or 'none'}, found {actual or 'none'}",
            )

    has_pull_request = bool(re.search(r"^  pull_request\s*:", source, re.MULTILINE))
    if has_pull_request:
        for job_id in actual_writes:
            block = job_texts.get(job_id, "")
            safe_event_gate = any(
                gate in block
                for gate in (
                    "github.event_name == 'workflow_dispatch'",
                    "github.event_name == 'push'",
                    "github.event.pull_request.head.repo.full_name == github.repository",
                )
            )
            if not safe_event_gate:
                fail(errors, path, f"write-capable job {job_id} lacks a fork-safe event/source gate")
        for job_id, block in job_texts.items():
            if "secrets." in block and "github.event_name == 'workflow_dispatch'" not in block:
                fail(
                    errors,
                    path,
                    f"job {job_id} references secrets in a pull_request workflow without a workflow_dispatch-only gate",
                )

    action_count = 0
    for index, line in enumerate(lines):
        match = re.match(r"^\s*uses:\s*([^\s#]+)", line)
        if not match:
            continue
        target = match.group(1).strip("\"'")
        if target.startswith("./"):
            continue
        if target.startswith("docker://"):
            fail(errors, path, f"Docker-based Actions are not on the approved allowlist (line {index + 1})")
            continue
        action_name, separator, reference = target.rpartition("@")
        if not separator or not action_name:
            fail(errors, path, f"Action is not pinned to a full SHA (line {index + 1}): {target}")
            continue
        if action_name not in allowed_actions:
            fail(errors, path, f"Action is not approved in .github/allowed-actions.txt (line {index + 1}): {action_name}")
        if not SHA_RE.fullmatch(reference):
            fail(errors, path, f"Action reference must be a full 40-character commit SHA (line {index + 1}): {target}")
        action_count += 1

    checkout_exceptions = CHECKOUT_PERSISTENCE_EXCEPTIONS.get(relative, set())
    for job_id, start, end in jobs:
        for index in range(start, end):
            if not re.match(r"^\s*uses:\s*actions/checkout@", lines[index]):
                continue
            step_start = index
            while step_start >= start and not re.match(r"^\s{6}-\s*(?:name|uses):", lines[step_start]):
                step_start -= 1
            if step_start < start:
                fail(errors, path, f"cannot identify checkout step at line {index + 1}")
                continue
            step_end = end
            for candidate in range(step_start + 1, end):
                if re.match(r"^\s{6}-\s*(?:name|uses):", lines[candidate]):
                    step_end = candidate
                    break
            step_text = "\n".join(lines[step_start:step_end])
            credential_match = re.search(
                r"^\s+persist-credentials:\s*(true|false)\s*(?:#.*)?$",
                step_text,
                re.MULTILINE,
            )
            expected_credential = "true" if job_id in checkout_exceptions else "false"
            if not credential_match or credential_match.group(1) != expected_credential:
                fail(
                    errors,
                    path,
                    f"actions/checkout in job {job_id} must set persist-credentials: {expected_credential} explicitly (line {index + 1})",
                )

    print(f"Checked {relative}: {len(jobs)} jobs, {action_count} pinned Action references")


def main() -> int:
    errors: list[str] = []
    if not ALLOWLIST_FILE.is_file():
        print("ERROR: .github/allowed-actions.txt is missing", file=sys.stderr)
        return 1
    allowed_actions = {
        line.strip()
        for line in ALLOWLIST_FILE.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    }
    if not allowed_actions:
        print("ERROR: .github/allowed-actions.txt is empty", file=sys.stderr)
        return 1
    workflow_files = sorted(
        list(WORKFLOWS.rglob("*.yml")) + list(WORKFLOWS.rglob("*.yaml"))
    )
    if not workflow_files:
        print("ERROR: no workflow files found", file=sys.stderr)
        return 1
    for workflow in workflow_files:
        check_workflow(workflow, allowed_actions, errors)
    if errors:
        print("\nGitHub Actions security policy FAILED:", file=sys.stderr)
        for error in errors:
            print(f" - {error}", file=sys.stderr)
        return 1
    print(
        f"PASS: {len(workflow_files)} workflows comply with the action allowlist, "
        "full-SHA pinning, read-only workflow defaults, scoped job permissions, "
        "fork-PR gates, and checkout credential policy."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
