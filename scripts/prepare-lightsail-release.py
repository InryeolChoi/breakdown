"""Verify a published release on the GitHub Actions runner."""
from io import BytesIO
import json
import re
import subprocess
import sys
from zipfile import ZipFile

REPO = "InryeolChoi/breakdoze"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def valid_run(value):
    return re.fullmatch(r"[1-9][0-9]{0,19}", str(value))


def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, timeout=60).stdout


def api(path):
    return json.loads(run("gh", "api", f"repos/{REPO}/{path}"))


def release(run_id):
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
    archive = run("gh", "api", f"repos/{REPO}/actions/artifacts/{artifact['id']}/zip")
    with ZipFile(BytesIO(archive)) as zipped, zipped.open("release.json") as entry:
        payload = entry.read(64_001)
    require(len(payload) <= 64_000, "Release manifest is too large")
    manifest = json.loads(payload)
    sha = manifest["sha"]
    require(isinstance(sha, str) and re.fullmatch(r"[a-f0-9]{40}", sha), "Invalid release manifest SHA")
    ci_id = manifest["ci_run"]
    require(valid_run(ci_id), "Invalid CI run ID")
    ci = api(f"actions/runs/{ci_id}")
    require(ci["path"] == ".github/workflows/ci.yml" and ci["event"] == "push"
            and ci["head_branch"] == "main" and ci["head_sha"] == sha
            and ci["conclusion"] == "success", "The exact SHA requires successful main CI")
    return manifest


if __name__ == "__main__":
    require(len(sys.argv) == 2, "Expected one release run ID")
    print(json.dumps(release(sys.argv[1]), separators=(",", ":")))
