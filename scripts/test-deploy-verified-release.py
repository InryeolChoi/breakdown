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
runner_spec = importlib.util.spec_from_file_location(
    "prepare_release", Path(__file__).with_name("prepare-lightsail-release.py"),
)
runner = importlib.util.module_from_spec(runner_spec)
runner_spec.loader.exec_module(runner)
PREVIOUS = "a" * 40
CANDIDATE = "b" * 40
IMAGES = {service: f"{deployment.REGISTRY}-{service}@sha256:{'c' * 64}" for service in deployment.APPS}
MANIFEST = {"ci_run": "12", "images": IMAGES, "sha": CANDIDATE}
PAYLOAD = json.dumps(MANIFEST).encode()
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
            zipped.writestr("release.json", PAYLOAD)
        return archive.getvalue()

    def test_exact_main_ci_and_immutable_images_are_accepted(self):
        with patch.object(runner, "api", side_effect=self.metadata(CANDIDATE)), \
             patch.object(runner, "run", return_value=self.archive()):
            self.assertEqual(runner.release("10"), MANIFEST)

    def test_ci_for_another_sha_cannot_authorize_release(self):
        with patch.object(runner, "api", side_effect=self.metadata(PREVIOUS)), \
             patch.object(runner, "run", return_value=self.archive()):
            with self.assertRaisesRegex(ValueError, "exact SHA"):
                runner.release("10")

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
        self.env = self.state / ".env"
        self.env_text = ("POSTGRES_PASSWORD=keep-me\n"
                         f"BREAKGROUND_FRONTEND_IMAGE={PREVIOUS_IMAGES['frontend']}\n"
                         f"BREAKGROUND_BACKEND_IMAGE={PREVIOUS_IMAGES['backend']}\n"
                         "BREAKDOZE_PUBLIC_URL=https://breakground.test")
        self.env.write_text(self.env_text)
        self.env.chmod(0o600)
        mocks = {
            "check_changes": None,
            "check_backup": None,
            "fetch": b"[]",
            "run": CANDIDATE.encode(),
            "running_images": PREVIOUS_IMAGES,
            "container_ids": {"postgres": "1" * 64, "gateway": "2" * 64},
            "switch_images": None,
        }
        for name, result in mocks.items():
            setattr(self, name, self.enterContext(patch.object(deployment, name, return_value=result)))
        self.enterContext(patch.object(deployment, "image_id", side_effect=lambda ref: ref))

    def deploy(self):
        deployment.deploy(self.state, self.state, "https://breakground.test", CANDIDATE, IMAGES,
                          self.state / "db.dump", self.current)

    def test_open_room_does_not_block_a_release(self):
        # Decided 2026-12-11: an open V1 chat room no longer holds a release back.
        self.fetch.return_value = b'[{"id":1}]'
        self.deploy()
        self.switch_images.assert_called_once()
        self.assertEqual(json.loads((self.state / "active.json").read_text())["sha"], CANDIDATE)

    def test_mismatched_image_revision_blocks_switch(self):
        self.run.return_value = PREVIOUS.encode()
        with self.assertRaisesRegex(ValueError, "revision does not match"):
            self.deploy()
        self.switch_images.assert_not_called()
        self.assertFalse((self.state / "pending.json").exists())

    def test_healthy_candidate_updates_active_state(self):
        self.deploy()
        self.assertEqual(json.loads((self.state / "active.json").read_text()), {"sha": CANDIDATE, "images": IMAGES})
        self.assertFalse((self.state / "pending.json").exists())
        self.switch_images.assert_called_once()

    def test_healthy_candidate_sets_only_the_env_image_lines(self):
        self.deploy()
        self.assertEqual(self.env.read_text().splitlines(), [
            "POSTGRES_PASSWORD=keep-me",
            f"BREAKGROUND_FRONTEND_IMAGE={IMAGES['frontend']}",
            f"BREAKGROUND_BACKEND_IMAGE={IMAGES['backend']}",
            "BREAKDOZE_PUBLIC_URL=https://breakground.test",
        ])
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)

    def test_failed_record_restores_env_and_containers(self):
        write = deployment.atomic_json

        def fail_on_active(path, payload):
            if path.name == "active.json":
                raise OSError("disk full")
            write(path, payload)

        with patch.object(deployment, "atomic_json", side_effect=fail_on_active):
            with self.assertRaisesRegex(OSError, "disk full"):
                self.deploy()
        self.assertEqual(self.env.read_text(), self.env_text)
        self.assertEqual(self.switch_images.call_args.args[1], PREVIOUS_IMAGES)
        self.assertEqual(json.loads((self.state / "active.json").read_text()), self.current)

    def test_failed_health_check_restores_both_preexisting_images(self):
        self.switch_images.side_effect = [RuntimeError("unhealthy"), None]
        with self.assertRaisesRegex(RuntimeError, "unhealthy"):
            self.deploy()
        self.assertEqual(self.switch_images.call_args.args[1], PREVIOUS_IMAGES)
        self.assertEqual(json.loads((self.state / "active.json").read_text()), self.current)
        self.assertEqual(self.env.read_text(), self.env_text)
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
        self.request(PAYLOAD)
        self.deploy.assert_called_once_with(
            self.state.resolve(), self.state, "https://breakground.test", CANDIDATE, IMAGES, self.backup, {"sha": PREVIOUS},
        )

    def test_invalid_ssh_input_never_contacts_docker(self):
        bad_image = {**MANIFEST, "images": {**IMAGES, "frontend": "ghcr.io/other/frontend:latest"}}
        for request in (b"", b"10\n", b"[" + b" " * 64_000, json.dumps(bad_image).encode()):
            with self.subTest(request=request[:50]), self.assertRaisesRegex(ValueError, "[Mm]anifest|image reference"):
                self.request(request)
        self.run.assert_not_called()
        self.deploy.assert_not_called()

    def test_shared_lock_rejects_overlapping_deployment(self):
        with (self.state / "deploy.lock").open("a") as lock:
            deployment.fcntl.flock(lock, deployment.fcntl.LOCK_EX)
            with self.assertRaisesRegex(RuntimeError, "holds the lock"):
                self.request(PAYLOAD)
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
cmp -s - "$MANIFEST_FIXTURE"
exit 42
""")
            ssh.chmod(0o700)
            manifest = Path(temporary) / "release.json"
            manifest.write_bytes(PAYLOAD)
            result = subprocess.run(
                ["bash", str(Path(__file__).with_name("deploy-lightsail-ssh.sh")), str(manifest)],
                env={**os.environ, "PATH": temporary + os.pathsep + os.environ["PATH"],
                     "LIGHTSAIL_HOST": "host.example", "MANIFEST_FIXTURE": str(manifest),
                     "LIGHTSAIL_SSH_KEY": "fixture", "LIGHTSAIL_KNOWN_HOSTS": "fixture"},
                capture_output=True, text=True, timeout=5,
            )
            self.assertEqual(result.returncode, 42, result.stderr)


if __name__ == "__main__":
    unittest.main()
