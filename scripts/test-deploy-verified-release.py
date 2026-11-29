"""Exercise the release guards and the image-switch transaction without remote writes."""
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("deploy_release", Path(__file__).with_name("deploy-verified-release.py"))
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)
PREVIOUS = "a" * 40
CANDIDATE = "b" * 40
IMAGES = {service: f"{deployment.REGISTRY}-{service}@sha256:{'c' * 64}" for service in deployment.APPS}
PREVIOUS_IMAGES = {service: f"sha256:{index * 64}" for service, index in zip(deployment.APPS, "12")}


class ReleaseTest(unittest.TestCase):
    def metadata(self, ci_sha):
        return [
            {"path": ".github/workflows/release.yml", "event": "workflow_run",
             "head_branch": "main", "conclusion": "success"},
            {"artifacts": [{"id": 100, "name": "release-manifest", "expired": False, "size_in_bytes": 500}]},
            {"path": ".github/workflows/ci.yml", "event": "push", "head_branch": "main",
             "head_sha": ci_sha, "conclusion": "success"},
        ]

    def archive(self):
        archive = io.BytesIO()
        with ZipFile(archive, "w") as zipped:
            zipped.writestr("release.json", json.dumps({"ci_run": "12", "images": IMAGES, "sha": CANDIDATE}))
        return archive.getvalue()

    def test_exact_main_ci_and_immutable_images_are_accepted(self):
        with patch.object(deployment, "api", side_effect=self.metadata(CANDIDATE)), \
             patch.object(deployment, "run", return_value=self.archive()):
            self.assertEqual(deployment.release("10"), (CANDIDATE, IMAGES))

    def test_ci_for_another_sha_cannot_authorize_release(self):
        with patch.object(deployment, "api", side_effect=self.metadata(PREVIOUS)), \
             patch.object(deployment, "run", return_value=self.archive()):
            with self.assertRaisesRegex(ValueError, "exact SHA"):
                deployment.release("10")

    def test_schema_change_requires_manual_release(self):
        with patch.object(deployment, "run"), patch.object(deployment.subprocess, "run") as process:
            process.return_value = subprocess.CompletedProcess([], 1)
            with self.assertRaisesRegex(ValueError, "manual release"):
                deployment.check_changes(Path("/unused"), PREVIOUS, CANDIDATE)
            self.assertIn("src/main/resources/db", process.call_args.args[0])

class DeployTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name)
        self.current = {"sha": PREVIOUS, "images": PREVIOUS_IMAGES}
        deployment.atomic_json(self.state / "active.json", self.current)
        mocks = {
            "release": (CANDIDATE, IMAGES),
            "check_changes": None,
            "check_backup": None,
            "fetch": b"[]",
            "run": b"",
            "running_images": PREVIOUS_IMAGES,
            "container_ids": {"postgres": "1" * 64, "gateway": "2" * 64},
            "switch_images": None,
        }
        for name, result in mocks.items():
            setattr(self, name, self.enterContext(patch.object(deployment, name, return_value=result)))
        self.enterContext(patch.object(deployment, "image_id", side_effect=lambda ref: ref))

    def deploy(self):
        deployment.deploy(self.state, self.state, "https://breakground.test", "10", self.state / "db.dump", self.current)

    def test_open_room_prevents_a_pull(self):
        self.fetch.return_value = b'[{"id":1}]'
        with self.assertRaisesRegex(ValueError, "room is open"):
            self.deploy()
        self.run.assert_not_called()
        self.switch_images.assert_not_called()

    def test_healthy_candidate_updates_active_state(self):
        self.deploy()
        self.assertEqual(json.loads((self.state / "active.json").read_text()), {"sha": CANDIDATE, "images": IMAGES})
        self.assertFalse((self.state / "pending.json").exists())
        self.switch_images.assert_called_once()

    def test_failed_health_check_restores_both_preexisting_images(self):
        self.switch_images.side_effect = [RuntimeError("unhealthy"), None]
        with self.assertRaisesRegex(RuntimeError, "unhealthy"):
            self.deploy()
        self.assertEqual(self.switch_images.call_args.args[1], PREVIOUS_IMAGES)
        self.assertEqual(json.loads((self.state / "active.json").read_text()), self.current)
        self.assertFalse((self.state / "pending.json").exists())
        with self.assertRaisesRegex(ValueError, "failed a previous deployment"):
            self.deploy()

    def test_failed_rollback_blocks_another_switch(self):
        self.switch_images.side_effect = RuntimeError("unhealthy")
        with self.assertRaisesRegex(RuntimeError, "unhealthy"):
            self.deploy()
        self.assertEqual(json.loads((self.state / "pending.json").read_text())["rollback_images"], PREVIOUS_IMAGES)
        with self.assertRaisesRegex(ValueError, "interrupted switch"):
            self.deploy()


class SshReleaseTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.state = Path(temporary.name)
        config = self.state / "config.json"
        self.backup = self.state / "db.dump"
        deployment.atomic_json(config, {"project_dir": str(self.state), "origin": "https://breakground.test",
                                        "backup_file": str(self.backup)})
        deployment.atomic_json(self.state / "active.json", {"sha": PREVIOUS})
        self.enterContext(patch.object(deployment, "CONFIG_FILE", config))
        self.enterContext(patch.object(deployment, "STATE_DIR", self.state))
        self.enterContext(patch.object(os.sys, "argv", ["deploy-verified-release.py"]))
        self.enterContext(patch.dict(os.environ, {"DOCKER_HOST": ""}))
        self.run = self.enterContext(patch.object(deployment, "run", return_value=b"unix:///var/run/docker.sock"))
        self.deploy = self.enterContext(patch.object(deployment, "deploy"))

    def request(self, value):
        with patch.object(os.sys, "stdin", SimpleNamespace(buffer=io.BytesIO(value))):
            deployment.main()

    def test_valid_ssh_request_dispatches_release(self):
        self.request(b"10\n")
        self.deploy.assert_called_once_with(
            self.state.resolve(), self.state, "https://breakground.test", "10", self.backup, {"sha": PREVIOUS},
        )

    def test_invalid_ssh_input_never_contacts_docker(self):
        for request in (b"", b"10", b"10;whoami\n", b"0\n", b"9" * 21 + b"\n"):
            with self.subTest(request=request), self.assertRaisesRegex(ValueError, "Invalid release run ID"):
                self.request(request)
        self.run.assert_not_called()
        self.deploy.assert_not_called()

    def test_shared_lock_rejects_overlapping_deployment(self):
        with (self.state / "deploy.lock").open("a") as lock:
            deployment.fcntl.flock(lock, deployment.fcntl.LOCK_EX)
            with self.assertRaisesRegex(RuntimeError, "holds the lock"):
                self.request(b"10\n")
        self.deploy.assert_not_called()


class SshClientTest(unittest.TestCase):
    def test_ssh_pins_host_key_and_propagates_remote_failure(self):
        with tempfile.TemporaryDirectory() as temporary:
            ssh = Path(temporary) / "ssh"
            ssh.write_text("""#!/bin/bash
set -eu
args=" $* "
[[ "$args" == *" StrictHostKeyChecking=yes "* &&
   "$args" == *" GlobalKnownHostsFile=/dev/null "* &&
   "$args" == *" breakground-deploy@host.example " ]]
[[ -z "${LIGHTSAIL_SSH_KEY:-}" && -z "${LIGHTSAIL_KNOWN_HOSTS:-}" ]]
read -r release
[[ "$release" = 10 ]]
exit 42
""")
            ssh.chmod(0o700)
            result = subprocess.run(
                ["bash", str(Path(__file__).with_name("deploy-lightsail-ssh.sh"))],
                env={**os.environ, "PATH": temporary + os.pathsep + os.environ["PATH"],
                     "LIGHTSAIL_HOST": "host.example", "RELEASE_RUN": "10",
                     "LIGHTSAIL_SSH_KEY": "fixture", "LIGHTSAIL_KNOWN_HOSTS": "fixture"},
                capture_output=True, text=True, timeout=5,
            )
            self.assertEqual(result.returncode, 42, result.stderr)


if __name__ == "__main__":
    unittest.main()
