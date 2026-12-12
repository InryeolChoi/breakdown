#!/usr/bin/python3 -I
"""Apply a verified GitHub release on the Lightsail Compose host."""
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

REPO = "InryeolChoi/breakdoze"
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
CONFIG_FILE = Path("/etc/breakground-release.json")
# The V2 backend needs about 18 s from container start to a ready Spring context (2026-12-12 trial).
HEALTH_TIMEOUT = 120
HEALTH_INTERVAL = 2
STATE_DIR = Path("/var/lib/breakground-release")


def run(*args, env=None, timeout=60):
    return subprocess.run(args, env=env, check=True, stdout=subprocess.PIPE, timeout=timeout).stdout


def require(condition, message):
    if not condition:
        raise ValueError(message)


def valid_sha(value):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{40}", value)


def parse_manifest(payload):
    require(0 < len(payload) <= 64_000, "Invalid release manifest size")
    try:
        manifest = json.loads(payload)
    except ValueError as error:
        raise ValueError("Invalid release manifest JSON") from error
    require(isinstance(manifest, dict) and valid_sha(manifest.get("sha")), "Invalid release manifest SHA")
    images = manifest.get("images")
    require(isinstance(images, dict), "Missing release images")
    for service in APPS:
        ref = images.get(service)
        require(isinstance(ref, str) and re.fullmatch(re.escape(f"{REGISTRY}-{service}@sha256:") + "[a-f0-9]{64}", ref),
                f"Invalid immutable {service} image reference")
    return manifest["sha"], {service: images[service] for service in APPS}


def check_changes(project, previous, candidate):
    require(valid_sha(previous), "Seed active.json with the verified current production SHA")
    git = ("git", "-C", str(project))
    run(*git, "fetch", "--no-tags", GITHUB, "refs/heads/main", timeout=120)
    run(*git, "merge-base", "--is-ancestor", candidate, "FETCH_HEAD")
    run(*git, "merge-base", "--is-ancestor", previous, candidate)
    result = subprocess.run((*git, "diff", "--quiet", previous, candidate, "--", *MANUAL_PATHS), timeout=30)
    require(result.returncode == 0, "DB, Compose or deploy configuration changed. Use the manual release procedure")


def check_backup(backup):
    require(backup.is_absolute() and backup.is_file(), "An existing absolute backup_file is required")
    age = time.time() - backup.stat().st_mtime
    require(0 <= age <= 24 * 3600, "A backup created within the last 24 hours is required")
    run("pg_restore", "--list", str(backup))


def fetch(origin, path):
    with urlopen(origin + path, timeout=4) as response:
        require(response.geturl().startswith(origin + "/"), "Unexpected health-check redirect")
        return response.read(512_000)


def atomic_json(path, payload):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as tmp:
        name = tmp.name
        json.dump(payload, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(name, path)


def atomic_bytes(path, data):
    """Replace path keeping its mode and owner, as scripts/release-state.sh set-images does."""
    status = path.stat()
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        name = tmp.name
        tmp.write(data)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.chmod(name, status.st_mode & 0o777)
    if os.geteuid() == 0:
        os.chown(name, status.st_uid, status.st_gid)
    os.replace(name, path)


def env_with_images(original, images):
    """The .env text with only the two image references set; every other line is kept as is."""
    wanted = {f"BREAKGROUND_{service.upper()}_IMAGE": ref for service, ref in images.items()}
    lines, seen = [], set()
    for line in original.decode().splitlines(keepends=True):
        name = line.split("=", 1)[0]
        if name in wanted:
            line = f"{name}={wanted[name]}\n"
            seen.add(name)
        lines.append(line)
    for name in wanted:
        if name not in seen:
            if lines and not lines[-1].endswith("\n"):
                lines[-1] += "\n"
            lines.append(f"{name}={wanted[name]}\n")
    return "".join(lines).encode()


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


def app_problem(command):
    """Why an app container can no longer come up (it exited, crashed or failed its health check), else None."""
    for service in APPS:
        ids = run(*command, "ps", "-a", "-q", service).decode().split()
        if len(ids) != 1:
            continue  # Compose may still be replacing the container.
        status, restarts, health = (run(
            "docker", "inspect", "--format",
            "{{.State.Status}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}", ids[0],
        ).decode().split() + ["", "", ""])[:3]
        if status in ("exited", "dead", "restarting") or restarts not in ("", "0") or health == "unhealthy":
            return f"{service} container is {status} (restarts {restarts}, health {health})"
    return None


def switch_images(command, images, expected, protected, origin):
    """Start the images, then poll until healthy (at most HEALTH_TIMEOUT s); give up early if a container dies."""
    env = {**os.environ, **{f"BREAKGROUND_{service.upper()}_IMAGE": ref for service, ref in images.items()}}
    run(*command, "up", "-d", "--no-deps", "--no-build", "--pull", "never", *APPS, env=env, timeout=60)
    deadline = time.monotonic() + HEALTH_TIMEOUT
    while True:
        try:
            problem = app_problem(command)
            if problem is None:
                fetch(origin, "/minimal")
                require(isinstance(json.loads(fetch(origin, "/api/rooms")), list), "Invalid room API response")
                if running_images(command) == expected and container_ids(command, PROTECTED_SERVICES) == protected:
                    return
        except (OSError, ValueError, subprocess.SubprocessError):
            problem = None
        if problem:
            raise RuntimeError(f"Stopped waiting: {problem}")
        if time.monotonic() >= deadline:
            raise RuntimeError(f"Health checks, image IDs or protected services differ from the expected deployment "
                               f"after {HEALTH_TIMEOUT} s")
        time.sleep(HEALTH_INTERVAL)


def deploy(project, state, origin, sha, images, backup, current):
    journal = state / "pending.json"
    require(not journal.exists(), "An interrupted switch requires operator recovery. See pending.json")
    if current["sha"] == sha:
        print(f"Already deployed {sha}")
        return
    failed = state / "failed.json"
    require(not failed.exists() or json.loads(failed.read_text())["sha"] != sha,
            "This SHA failed a previous deployment. Investigate before clearing failed.json")
    check_changes(project, current["sha"], sha)
    check_backup(backup)
    for ref in images.values():
        run("docker", "pull", ref, timeout=300)
        revision = run("docker", "image", "inspect", "--format",
                       '{{ index .Config.Labels "org.opencontainers.image.revision" }}', ref).decode().strip()
        require(revision == sha, "Image revision does not match the release SHA")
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
        env_file = project / ".env"
        original_env = env_file.read_bytes()
        atomic_json(journal, {"candidate": sha, "previous": current["sha"], "rollback_images": previous})
        try:
            switch_images(command, images, expected, protected, origin)
            # .env and active.json name the new images, so release-state.sh check stays consistent.
            atomic_bytes(env_file, env_with_images(original_env, images))
            atomic_json(state / "active.json", {"sha": sha, "images": images})
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
            print(f"Deployment {sha} failed. Restoring {current['sha']}", flush=True)
            switch_images(command, previous, previous, protected, origin)
            if env_file.read_bytes() != original_env:
                atomic_bytes(env_file, original_env)
            atomic_json(failed, {"sha": sha, "restored_sha": current["sha"]})
            journal.unlink()
            raise
        journal.unlink()
        print(f"Deployed {sha}")


def main():
    require(len(sys.argv) == 1, "This command accepts only a release manifest on stdin")
    sha, images = parse_manifest(sys.stdin.buffer.read(64_001))
    config = json.loads(CONFIG_FILE.read_text())
    project = Path(config["project_dir"])
    origin = config["origin"]
    require(project.is_absolute(), "Use an absolute Compose project path")
    require(re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]+)?", origin),
            "Use a verified HTTPS origin")
    state = STATE_DIR
    with (state / "deploy.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError("Another deployment holds the lock") from error
        current = json.loads((state / "active.json").read_text())
        require(not os.environ.get("DOCKER_HOST") and run(
            "docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"
        ).startswith(b"unix://"), "Use the Lightsail host's local Docker socket")
        deploy(project.resolve(), state, origin, sha, images, Path(config["backup_file"]), current)


if __name__ == "__main__":
    main()
