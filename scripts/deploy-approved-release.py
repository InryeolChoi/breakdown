#!/usr/bin/env python3
"""Reconcile an operator-approved GHCR release on the Compose host."""
import argparse
import fcntl
import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.request import urlopen
from zipfile import ZipFile

REPO = "InryeolChoi/breakdown"
GITHUB = f"https://github.com/{REPO}.git"
REGISTRY = f"ghcr.io/{REPO.lower()}"
APPS = ("frontend", "backend")
PROTECTED_SERVICES = ("postgres", "gateway")
MANUAL_PATHS = (
    "src/main/resources/db",
    ":(glob)src/main/resources/application*.yml",
    ":(glob)src/main/resources/application*.properties",
    "compose.production.yml", "deploy/Caddyfile", ":(glob)deploy/**/*.sql",
)
SWAP_BUDGET = timedelta(minutes=3)


def run(*args, env=None, timeout=60):
    return subprocess.run(args, env=env, check=True, stdout=subprocess.PIPE, timeout=timeout).stdout


def require(condition, message):
    if not condition:
        raise ValueError(message)


def valid_sha(value):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{40}", value)


def valid_run(value):
    return re.fullmatch(r"[1-9][0-9]*", str(value))


def api(path):
    return json.loads(run("gh", "api", f"repos/{REPO}/{path}"))


def release(approval):
    run_id = approval["release_run"]
    require(valid_run(run_id), "Invalid release run ID")
    job = api(f"actions/runs/{run_id}")
    require(job["path"] == ".github/workflows/release.yml" and job["event"] == "workflow_run"
            and job["head_branch"] == "main" and job["conclusion"] == "success",
            "Release workflow has not succeeded on main")
    items = api(f"actions/runs/{run_id}/artifacts")["artifacts"]
    manifests = [item for item in items if item["name"] == "release-manifest" and not item["expired"]]
    require(len(manifests) == 1, "Exactly one unexpired release manifest is required")
    artifact = manifests[0]
    require(artifact["size_in_bytes"] < 128_000, "Release manifest archive is too large")
    with tempfile.TemporaryFile() as archive:
        archive.write(run("gh", "api", f"repos/{REPO}/actions/artifacts/{artifact['id']}/zip"))
        with ZipFile(archive) as zipped:
            with zipped.open("release.json") as entry:
                manifest = json.loads(entry.read(64_000))
    sha = manifest["sha"]
    require(valid_sha(sha) and sha == approval["sha"], "Manifest SHA does not match approval")
    ci_id = manifest["ci_run"]
    require(valid_run(ci_id), "Invalid CI run ID")
    ci = api(f"actions/runs/{ci_id}")
    require(ci["path"] == ".github/workflows/ci.yml" and ci["event"] == "push"
            and ci["head_branch"] == "main" and ci["head_sha"] == sha
            and ci["conclusion"] == "success", "The exact SHA requires successful main CI")
    images = manifest["images"]
    for service in APPS:
        require(re.fullmatch(re.escape(f"{REGISTRY}-{service}@sha256:") + "[a-f0-9]{64}", images[service]),
                f"Invalid immutable {service} image reference")
    return sha, {service: images[service] for service in APPS}


def check_changes(project, previous, candidate):
    require(valid_sha(previous), "Seed active.json with the verified current production SHA")
    git = ("git", "-C", str(project))
    run(*git, "fetch", "--no-tags", GITHUB, "refs/heads/main", timeout=120)
    run(*git, "merge-base", "--is-ancestor", candidate, "FETCH_HEAD")
    run(*git, "merge-base", "--is-ancestor", previous, candidate)
    result = subprocess.run((*git, "diff", "--quiet", previous, candidate, "--", *MANUAL_PATHS), timeout=30)
    require(result.returncode == 0, "DB, Compose or deploy configuration changed. Use the manual release procedure")


def check_backup(approval):
    backup = Path(approval["backup_file"])
    require(backup.is_absolute() and backup.is_file(), "An existing absolute backup_file is required")
    age = time.time() - backup.stat().st_mtime
    require(0 <= age <= 24 * 3600, "A backup created within the last 24 hours is required")
    with backup.open("rb") as file:
        require(hashlib.file_digest(file, "sha256").hexdigest() == approval["backup_sha256"],
                "Backup digest differs from the approved backup")
    run("pg_restore", "--list", str(backup))


def fetch(origin, path):
    with urlopen(origin + path, timeout=4) as response:
        require(response.geturl().startswith(origin + "/"), "Unexpected health-check redirect")
        return response.read(512_000)


def require_closed_rooms(origin):
    require(json.loads(fetch(origin, "/api/rooms")) == [], "A chat room is open or the room API is invalid")


def window(approval):
    deadline = datetime.fromisoformat(approval["window_ends_at"])
    now = datetime.now(timezone.utc)
    begins = datetime.fromisoformat(approval["window_starts_at"])
    require(begins <= now and deadline - now >= SWAP_BUDGET,
            "Outside the approved deploy window or insufficient time for rollback")


def atomic_json(path, payload):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as tmp:
        name = tmp.name
        json.dump(payload, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(name, path)


def compose(project, override):
    return ("docker", "compose", "--project-directory", str(project), "--env-file", str(project / ".env"), "-f",
            str(project / "compose.production.yml"), "-f", str(override))


def container_ids(command, services):
    ids = {service: run(*command, "ps", "-q", service).decode().strip() for service in services}
    require(all(re.fullmatch(r"[a-f0-9]{12,64}", id_) for id_ in ids.values()), "Expected one running container per service")
    return ids


def image_id(ref):
    return run("docker", "image", "inspect", "--format", "{{.Id}}", ref).decode().strip()


def running_images(command):
    return {service: run("docker", "inspect", "--format", "{{.Image}}", container).decode().strip()
            for service, container in container_ids(command, APPS).items()}


def switch_images(command, images, expected, protected, origin):
    env = {**os.environ, **{f"BREAKGROUND_{service.upper()}_IMAGE": ref for service, ref in images.items()}}
    run(*command, "up", "-d", "--no-deps", "--no-build", "--pull", "never", *APPS, env=env, timeout=60)
    for _ in range(8):
        try:
            fetch(origin, "/minimal")
            require(isinstance(json.loads(fetch(origin, "/api/rooms")), list), "Invalid room API response")
            if running_images(command) == expected and container_ids(command, PROTECTED_SERVICES) == protected:
                return
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
        time.sleep(2)
    raise RuntimeError("Health checks, image IDs or protected services differ from the expected deployment")


def deploy(project, state, origin, approval, current):
    journal = state / "pending.json"
    require(not journal.exists(), "An interrupted switch requires operator recovery. See pending.json")
    sha, images = release(approval)
    if current["sha"] == sha:
        print(f"Already deployed {sha}")
        return
    failed = state / "failed.json"
    require(not failed.exists() or json.loads(failed.read_text())["sha"] != sha,
            "This SHA failed a previous deployment. Investigate before clearing failed.json")
    check_changes(project, current["sha"], sha)
    window(approval)
    check_backup(approval)
    require_closed_rooms(origin)
    for ref in images.values():
        run("docker", "pull", ref, timeout=300)
    with tempfile.TemporaryDirectory(dir=state) as temporary:
        override = Path(temporary) / "no-migrations.yml"
        override.write_text("services:\n  backend:\n    environment:\n      SPRING_FLYWAY_ENABLED: 'false'\n")
        command = compose(project, override)
        previous = running_images(command)
        require(previous == {service: image_id(current["images"][service]) for service in APPS},
                "Running images differ from the verified baseline in active.json")
        for ref in previous.values():
            require(re.fullmatch(r"sha256:[a-f0-9]{64}", ref) and image_id(ref) == ref,
                    "Running rollback image is unavailable")
        protected = container_ids(command, PROTECTED_SERVICES)
        expected = {service: image_id(ref) for service, ref in images.items()}
        window(approval)
        require_closed_rooms(origin)
        atomic_json(journal, {"candidate": sha, "previous": current["sha"], "rollback_images": previous})
        try:
            switch_images(command, images, expected, protected, origin)
            atomic_json(state / "active.json", {"sha": sha, "images": images})
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
            print(f"Deployment {sha} failed. Restoring {current['sha']}", flush=True)
            switch_images(command, previous, previous, protected, origin)
            atomic_json(failed, {"sha": sha, "restored_sha": current["sha"]})
            journal.unlink()
            raise
        journal.unlink()
        print(f"Deployed {sha} from release run {approval['release_run']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-dir", type=Path, default=os.environ.get("BREAKGROUND_PROJECT_DIR"))
    parser.add_argument("--state-dir", type=Path, required=True)
    parser.add_argument("--origin", default=os.environ.get("BREAKGROUND_ORIGIN"))
    parser.add_argument("--expected-sha")
    parser.add_argument("--expected-release-run")
    args = parser.parse_args()
    require(args.project_dir is not None, "Set the production Compose project directory")
    require(args.origin and re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]+)?", args.origin),
            "Use a verified HTTPS origin")
    requested = args.expected_sha is not None or args.expected_release_run is not None
    if requested:
        require(valid_sha(args.expected_sha) and valid_run(args.expected_release_run),
                "A remote request needs both a valid SHA and release run")
    state = args.state_dir.resolve()
    with (state / "deploy.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            require(not requested, "Another deployment holds the lock")
            print("Deployment lock is held")
            return
        approval_path = state / "approval.json"
        if not approval_path.exists():
            require(not requested, "No release approved on the host")
            print("No release approved")
            return
        require(not (state / "pending.json").exists(), "An interrupted switch requires operator recovery")
        approval = json.loads(approval_path.read_text())
        if requested:
            require(approval["sha"] == args.expected_sha and str(approval["release_run"]) == args.expected_release_run,
                    "Remote request differs from the host approval")
        current = json.loads((state / "active.json").read_text())
        if current["sha"] != approval["sha"]:
            require(not os.environ.get("DOCKER_HOST") and run(
                "docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"
            ).startswith(b"unix://"), "Use the Lightsail host's local Docker socket")
            deploy(args.project_dir.resolve(), state, args.origin, approval, current)


if __name__ == "__main__":
    main()
