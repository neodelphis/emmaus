import json
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import deploy

IMAGE_TAG = "sha-" + "a" * 40
URL = "https://emmaus.example"
VOLUME = "emmaus-production_postgres_data"
VERSION = "1.0.0"


class ProductionDeployTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.incoming = self.root / ".incoming-1-1"
        self.env_file = self.root / ".env.production"
        self.original_env = b"IMAGE_TAG=sha-previous\r\nSMTP_FROM='Emmaus <hello@example.org>'\r\n"
        self.env_file.write_bytes(self.original_env)
        self.env_file.chmod(0o600)
        for name in deploy.RELEASE_FILES:
            path = self.incoming / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("")

    def run_deploy(self, existing_volume, failing_check=None):
        commands = []
        health_checks = []

        def fake_run(command, **options):
            commands.append(command)
            if "config" in command:
                config = {
                    "services": {
                        "api": {"environment": {"FRONTEND_URL": URL, "APP_VERSION": VERSION}},
                    },
                    "networks": {"proxy": {"name": "proxy-net"}},
                    "volumes": {"postgres_data": {"name": VOLUME}},
                }
                return subprocess.CompletedProcess(command, 0, stdout=json.dumps(config))
            if command[:3] == ["docker", "volume", "ls"]:
                volumes = VOLUME if existing_volume else ""
                return subprocess.CompletedProcess(command, 0, stdout=volumes)
            return subprocess.CompletedProcess(command, 0)

        def check_endpoint(endpoint, key, expected):
            self.assertEqual(self.env_file.read_bytes(), self.original_env)
            health_checks.append((endpoint, key, expected))
            if key == failing_check:
                raise ValueError("Contrôle HTTPS en échec")

        with (
            patch.object(deploy.subprocess, "run", side_effect=fake_run),
            patch.object(deploy, "check_endpoint", side_effect=check_endpoint),
        ):
            deploy.deploy(
                self.root, self.incoming, IMAGE_TAG, URL, "actions", "token\n", "/tmp/docker",
                app_version=VERSION,
            )
        self.assertEqual(
            health_checks,
            [(f"{URL}/api/health", "status", "ok"), (f"{URL}/api/version", "version", VERSION)],
        )
        return commands

    def test_saves_tag_after_health_check_without_touching_other_values(self):
        commands = self.run_deploy(existing_volume=False)
        expected = self.original_env.replace(b"sha-previous", IMAGE_TAG.encode())
        expected += b"APP_VERSION=1.0.0\r\n"
        self.assertEqual(self.env_file.read_bytes(), expected)
        self.assertEqual(self.env_file.stat().st_mode & 0o777, 0o600)
        self.assertEqual((self.root / "docker/production/init-db.sh").stat().st_mode & 0o777, 0o755)
        self.assertFalse(any(command[-1].endswith("backup-db.py") for command in commands))

    def test_backs_up_existing_volume_before_deploying(self):
        commands = self.run_deploy(existing_volume=True)
        backup = next(i for i, cmd in enumerate(commands) if cmd[-1].endswith("backup-db.py"))
        start = next(i for i, cmd in enumerate(commands) if cmd[-1] == "180" and "up" in cmd)
        self.assertLess(backup, start)

    def test_keeps_previous_tag_if_health_check_fails(self):
        for key in ("status", "version"):
            with self.subTest(key=key):
                with self.assertRaisesRegex(ValueError, "HTTPS"):
                    self.run_deploy(existing_volume=True, failing_check=key)
                self.assertEqual(self.env_file.read_bytes(), self.original_env)

    def test_rejects_duplicate_tags(self):
        self.env_file.write_bytes(b"IMAGE_TAG=sha-1\nIMAGE_TAG=sha-2\n")
        with self.assertRaisesRegex(ValueError, "plusieurs lignes IMAGE_TAG"):
            deploy.updated_env(self.env_file, {"IMAGE_TAG": IMAGE_TAG})
