"""Exercise the release guards and the image-switch transaction without remote writes."""
import importlib.util
import io
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("deploy_release", Path(__file__).with_name("deploy-approved-release.py"))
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
            self.assertEqual(deployment.release({"release_run": 10, "sha": CANDIDATE}), (CANDIDATE, IMAGES))

    def test_ci_for_another_sha_cannot_authorize_release(self):
        with patch.object(deployment, "api", side_effect=self.metadata(PREVIOUS)), \
             patch.object(deployment, "run", return_value=self.archive()):
            with self.assertRaisesRegex(ValueError, "exact SHA"):
                deployment.release({"release_run": 10, "sha": CANDIDATE})

    def test_schema_change_requires_manual_release(self):
        with patch.object(deployment, "run"), patch.object(deployment.subprocess, "run") as process:
            process.return_value = subprocess.CompletedProcess([], 1)
            with self.assertRaisesRegex(ValueError, "manual release"):
                deployment.check_changes(Path("/unused"), PREVIOUS, CANDIDATE)
            self.assertIn("src/main/resources/db", process.call_args.args[0])

    def test_approved_window_requires_rollback_time(self):
        now = datetime.now(timezone.utc)
        with self.assertRaisesRegex(ValueError, "approved deploy window"):
            deployment.window({"window_starts_at": (now - timedelta(minutes=1)).isoformat(),
                               "window_ends_at": (now + timedelta(minutes=2)).isoformat()})


class DeployTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name)
        self.current = {"sha": PREVIOUS, "images": PREVIOUS_IMAGES}
        deployment.atomic_json(self.state / "active.json", self.current)
        self.approval = {"release_run": 10, "sha": CANDIDATE}
        mocks = {
            "release": (CANDIDATE, IMAGES),
            "check_changes": None,
            "check_backup": None,
            "window": None,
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
        deployment.deploy(self.state, self.state, "https://breakground.test", self.approval, self.current)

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


class ScheduledPullTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.state = Path(temporary.name)
        now = datetime.now(timezone.utc)
        self.approval = {
            "release_run": 10,
            "sha": CANDIDATE,
            "window_starts_at": (now - timedelta(minutes=5)).isoformat(),
            "window_ends_at": (now + timedelta(minutes=10)).isoformat(),
        }
        deployment.atomic_json(self.state / "active.json", {"sha": PREVIOUS})
        self.enterContext(patch.object(os.sys, "argv", [
            "deploy-approved-release.py", "--project-dir", temporary.name,
            "--state-dir", temporary.name, "--origin", "https://breakground.test",
        ]))
        self.enterContext(patch.dict(os.environ, {"DOCKER_HOST": ""}))
        self.fetch = self.enterContext(patch.object(deployment, "fetch", return_value=b"[]"))
        self.run = self.enterContext(patch.object(deployment, "run", return_value=b"unix:///var/run/docker.sock"))
        self.deploy = self.enterContext(patch.object(deployment, "deploy"))

    def approve(self):
        deployment.atomic_json(self.state / "approval.json", self.approval)

    def test_without_approval_does_not_contact_the_room_api_or_docker(self):
        deployment.main()
        self.fetch.assert_not_called()
        self.run.assert_not_called()
        self.deploy.assert_not_called()

    def test_waits_for_the_window_then_dispatches_locally(self):
        self.approve()
        with patch.object(deployment, "window_is_open", return_value=False):
            deployment.main()
        self.fetch.assert_not_called()
        self.run.assert_not_called()
        self.deploy.assert_not_called()
        deployment.main()
        self.deploy.assert_called_once_with(
            self.state.resolve(), self.state.resolve(), "https://breakground.test", self.approval, {"sha": PREVIOUS},
        )

    def test_open_room_defers_then_next_tick_can_deploy(self):
        self.approve()
        self.fetch.side_effect = [b'[{"id": 1}]', b'[]']
        deployment.main()
        self.run.assert_not_called()
        self.deploy.assert_not_called()
        deployment.main()
        self.deploy.assert_called_once()

    def test_applied_release_does_not_fetch_or_deploy_again(self):
        self.approve()
        deployment.atomic_json(self.state / "active.json", {"sha": CANDIDATE})
        deployment.main()
        self.fetch.assert_not_called()
        self.deploy.assert_not_called()


if __name__ == "__main__":
    unittest.main()
