"""Verify production validation with local files and simulated remote responses."""

import base64
from contextlib import redirect_stdout
import gzip
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "verify-production.py"
SPEC = importlib.util.spec_from_file_location("verify_production", SCRIPT)
VERIFY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(VERIFY)


class Response(io.BytesIO):
    status = 200


class ProductionVerificationTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="emie-production-verification-fixture-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.secret = "fixture-private-password"
        self.token = "f" * 64
        self.parameters = {
            "target_sha": "a" * 40,
            "jar_sha": hashlib.sha256(b"fixture jar").hexdigest(),
            "backup_dir": str(self.root / "backups"),
            "old_container": "emie-app-old-fixture",
            "target_version": "2.7.3",
        }
        self.configuration = {
            "SERVER_ROLE": "production-local", "SERVER_HOST": "private.fixture.invalid",
            "SERVER_USER": "fixture", "SERVER_PORT": "22", "SERVER_PASSWORD": self.secret,
            "SERVER_SUDO_PASSWORD": self.secret, "SERVER_PUBLIC_URL": "https://private.fixture.invalid",
            "SERVER_DEPLOY_DIR": str(self.root / "deploy"), "SERVER_INSECURE_TLS": "false",
            "SERVER_MYSQL_CONTAINER": "", "SERVER_REDIS_CONTAINER": "",
        }
        self.release_log = self.root / "release.log"
        self.release_log.write_text("\n".join(f"{name}={value}" for name, value in self.parameters.items()))

    def test_release_log_accepts_inline_version_and_requires_complete_consistent_fields(self):
        self.release_log.write_text(self.release_log.read_text().replace("target_version=", "current_version=2.7.2 target_version="))
        self.assertEqual(self.parameters, VERIFY.release_parameters(self.release_log))
        complete = self.release_log.read_text()
        for addition in ("\ntarget_sha=" + "b" * 40, "\njar_sha=not-a-sha"):
            self.release_log.write_text(complete + addition)
            with self.assertRaises(VERIFY.VerificationError):
                VERIFY.release_parameters(self.release_log)
        self.release_log.write_text("target_sha=" + "a" * 40)
        with self.assertRaises(VERIFY.VerificationError):
            VERIFY.release_parameters(self.release_log)

    def test_production_configuration_and_tls_follow_explicit_insecure_setting(self):
        with patch.dict(os.environ, self.configuration, clear=True):
            config = VERIFY.production_config(self.root)
        strict = VERIFY.tls_context(config)
        self.assertTrue(strict.check_hostname)
        self.assertEqual(ssl.CERT_REQUIRED, strict.verify_mode)
        config["SERVER_INSECURE_TLS"] = "true"
        insecure = VERIFY.tls_context(config)
        self.assertFalse(insecure.check_hostname)
        self.assertEqual(ssl.CERT_NONE, insecure.verify_mode)
        with patch.dict(os.environ, {**self.configuration, "SERVER_INSECURE_TLS": "yes"}, clear=True):
            with self.assertRaises(VERIFY.VerificationError):
                VERIFY.production_config(self.root)

    def test_assets_are_read_from_target_commit_and_copied_without_working_tree_inputs(self):
        content = {name: ("target commit asset " + name).encode() for name in VERIFY.ASSETS}
        batch = b"".join(b"a" * 40 + b" blob " + str(len(value)).encode() + b"\n" + value + b"\n"
                         for value in content.values())
        with patch.object(VERIFY.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, batch, b"")) as run:
            result = VERIFY.target_assets(self.root, self.parameters["target_sha"], self.root / "snapshot")
        self.assertEqual(1, run.call_count)
        queries = run.call_args.kwargs["input"].decode().splitlines()
        self.assertTrue(all(value.startswith(self.parameters["target_sha"] + ":src/main/resources/static/") for value in queries))
        for name, value in content.items():
            self.assertEqual(hashlib.sha256(value).hexdigest(), result[name])
            self.assertEqual(value, (self.root / "snapshot/src/main/resources/static" / name).read_bytes())

    def remote_fixture(self, *, errors=False, stale_sha=False, no_session=False, startup_logs=None):
        parameters = {**self.parameters, "deploy": self.configuration["SERVER_DEPLOY_DIR"],
                      "assets": {name: hashlib.sha256(name.encode()).hexdigest() for name in VERIFY.ASSETS},
                      "need_browser_token": True, "preflight_flyway_version": "123.4"}
        deploy = Path(parameters["deploy"])
        deploy.mkdir()
        (deploy / "release-sha.txt").write_text("b" * 40 if stale_sha else parameters["target_sha"])
        jar = deploy / "releases" / parameters["target_sha"] / "app.jar"
        jar.parent.mkdir(parents=True)
        jar.write_bytes(b"fixture jar")
        backup = Path(parameters["backup_dir"])
        backup.mkdir()
        (backup / "designpm.sql.gz").write_bytes(gzip.compress(os.urandom(4096)))
        (backup / "release-sha.txt").write_text("b" * 40)
        app = {"State": {"Status": "running", "Running": True, "OOMKilled": False, "StartedAt": "2026-11-04T12:00:00Z"},
               "RestartCount": 0, "Config": {"Env": ["SPRING_PROFILES_ACTIVE=prod", "APP_VERSION=2.7.3",
               "DESIGNPM_DB_PASSWORD=" + self.secret, "DESIGNPM_DB_USER=fixture", "DESIGNPM_DB_NAME=fixture",
               "SPRING_DATA_REDIS_PASSWORD=" + self.secret]},
               "Mounts": [{"Source": str(jar), "Destination": "/app/app.jar"}]}
        preview = {"State": {"Running": True, "OOMKilled": False}, "RestartCount": 2}
        previous = {"State": {"Status": "exited"}}
        commands = []

        def command(arguments, **kwargs):
            commands.append(arguments)
            if arguments[:2] == ("docker", "inspect"):
                output = json.dumps([app, preview, previous])
            elif arguments[:3] == ("docker", "exec", "emie-app"):
                output = parameters["jar_sha"] + "  /app/app.jar"
            elif arguments[:2] == ("gzip", "-t"):
                gzip.decompress(Path(arguments[2]).read_bytes())
                output = ""
            elif arguments[:2] == ("docker", "logs"):
                output = startup_logs if startup_logs is not None else (
                    "ERROR fixture startup failure" if errors else "INFO fixture startup ready")
            elif arguments[:2] == ("docker", "ps"):
                output = "fixture-mysql\tmysql:8.4\nfixture-redis\tredis:8.8.1"
            elif arguments[-1].startswith("SELECT version"):
                output = "123.4\n0"
            elif "SCAN" in arguments:
                output = json.dumps(["0", [] if no_session else ["designpm:session:" + self.token]])
            elif "MGET" in arguments:
                output = json.dumps([json.dumps({"role": "admin", "expiresAt": (time.time() + 300) * 1000})])
            else:
                self.fail("unexpected simulated remote command")
            return subprocess.CompletedProcess(arguments, 0, output, "")

        def http(request, **kwargs):
            path = request.full_url.removeprefix("http://127.0.0.1:8080")
            self.assertEqual("GET", request.method)
            if path == "/actuator/health":
                content = b'{"status":"UP"}'
            elif path == "/api/admin/public-config":
                content = b'{"system.version":"2.7.3"}'
            elif path == "/api/auth/me":
                self.assertEqual(self.token, request.get_header("X-auth-token"))
                content = b'{"role":"admin"}'
            else:
                content = ("index.html" if path == "/" else path[1:]).encode()
            return Response(content)

        output = io.StringIO()
        encoded = base64.b64encode(json.dumps(parameters).encode()).decode()
        with patch.object(sys, "argv", ["remote", encoded]), patch.object(subprocess, "run", side_effect=command), \
                patch.object(VERIFY.urllib.request, "urlopen", side_effect=http), redirect_stdout(output):
            try:
                exec(compile(VERIFY.REMOTE_SCRIPT, "remote-verification", "exec"), {})
            except SystemExit as error:
                self.assertEqual(1, error.code)
        return json.loads(output.getvalue()), commands

    def test_remote_checks_read_health_artifacts_backup_migrations_and_existing_session(self):
        payload, commands = self.remote_fixture()
        self.assertTrue(payload["ok"])
        self.assertEqual(self.token, payload["browser_token"])
        self.assertEqual("123.4", payload["checks"]["flywayVersion"])
        self.assertEqual("unchanged", payload["checks"]["flywayComparison"])
        self.assertTrue(all(arguments[0] in {"docker", "gzip"} for arguments in commands))
        self.assertFalse(any(value in {"restart", "stop", "run", "create", "rm", "migrate"}
                             for arguments in commands for value in arguments))
        self.assertNotIn(self.secret, json.dumps(payload))

    def test_remote_new_startup_errors_are_rejected_without_secret_output(self):
        payload, _ = self.remote_fixture(errors=True)
        self.assertEqual({"ok": False, "failedCheck": "startup_logs"}, payload)

    def test_jvm_out_of_memory_flags_do_not_count_as_application_errors(self):
        banner = "Picked up JAVA_TOOL_OPTIONS: -XX:+HeapDumpOnOutOfMemoryError -XX:+ExitOnOutOfMemoryError"
        payload, _ = self.remote_fixture(startup_logs=banner + "\nINFO fixture startup ready")
        self.assertTrue(payload["ok"])
        self.assertEqual(0, payload["checks"]["startupErrorCount"])

    def test_actual_out_of_memory_exception_still_blocks_verification(self):
        payload, _ = self.remote_fixture(startup_logs="Exception in thread main java.lang.OutOfMemoryError: Java heap space")
        self.assertEqual({"ok": False, "failedCheck": "startup_logs"}, payload)

    def test_unqualified_out_of_memory_exception_still_blocks_verification(self):
        payload, _ = self.remote_fixture(startup_logs="OutOfMemoryError: unable to create native thread")
        self.assertEqual({"ok": False, "failedCheck": "startup_logs"}, payload)

    def test_application_startup_failure_still_blocks_verification(self):
        payload, _ = self.remote_fixture(startup_logs="APPLICATION FAILED TO START")
        self.assertEqual({"ok": False, "failedCheck": "startup_logs"}, payload)

    def test_remote_stale_release_is_rejected(self):
        payload, _ = self.remote_fixture(stale_sha=True)
        self.assertEqual({"ok": False, "failedCheck": "release"}, payload)

    def test_no_existing_admin_session_is_an_explicit_optional_result(self):
        payload, _ = self.remote_fixture(no_session=True)
        self.assertTrue(payload["ok"])
        self.assertIsNone(payload["browser_token"])

    def test_main_reports_only_allowlisted_remote_failure_checks_without_remote_details(self):
        for failed_check in ("startup_logs", self.secret, {"private": self.token}, None):
            with self.subTest(failed_check_type=type(failed_check).__name__):
                remote = {"ok": False, "failedCheck": failed_check, "browser_token": self.token}
                completed = subprocess.CompletedProcess([], 1, json.dumps(remote), self.secret + self.token)
                output = io.StringIO()
                with patch.object(VERIFY, "production_config", return_value=self.configuration), \
                        patch.object(VERIFY, "target_assets", return_value={}), \
                        patch.object(VERIFY.subprocess, "run", return_value=completed) as ssh, \
                        patch.object(VERIFY, "public_assets") as public, redirect_stdout(output):
                    status = VERIFY.main(["--release-log", str(self.release_log)])
                self.assertEqual(1, status)
                result = json.loads(output.getvalue())
                self.assertEqual("failed", result["status"])
                self.assertEqual("remote_checks", result["failedPhase"])
                if failed_check == "startup_logs":
                    self.assertEqual("startup_logs", result["failedCheck"])
                else:
                    self.assertNotIn("failedCheck", result)
                self.assertEqual(1, ssh.call_count)
                public.assert_not_called()
                for private in (self.secret, self.token, self.configuration["SERVER_HOST"]):
                    self.assertNotIn(private, output.getvalue())

    def test_malformed_remote_output_exposes_only_the_remote_phase(self):
        for remote in ("not JSON " + self.secret, json.dumps([self.token])):
            with self.subTest(response_type="json" if remote.startswith("[") else "text"):
                output = io.StringIO()
                completed = subprocess.CompletedProcess([], 1, remote, self.secret)
                with patch.object(VERIFY, "production_config", return_value=self.configuration), \
                        patch.object(VERIFY, "target_assets", return_value={}), \
                        patch.object(VERIFY.subprocess, "run", return_value=completed), redirect_stdout(output):
                    status = VERIFY.main(["--release-log", str(self.release_log)])
                self.assertEqual(1, status)
                result = json.loads(output.getvalue())
                self.assertEqual("remote_checks", result["failedPhase"])
                self.assertNotIn("failedCheck", result)
                self.assertNotIn(self.secret, output.getvalue())
                self.assertNotIn(self.token, output.getvalue())

    def test_main_reports_limited_when_browser_is_skipped_and_never_prints_credentials(self):
        output = io.StringIO()
        with patch.object(VERIFY, "production_config", return_value=self.configuration), \
                patch.object(VERIFY, "target_assets", return_value={}), \
                patch.object(VERIFY, "remote_checks", return_value=({"health": True}, self.token)), \
                patch.object(VERIFY, "public_assets", return_value={"matched": True}), \
                patch.object(VERIFY, "browser_smoke") as browser, redirect_stdout(output):
            status = VERIFY.main(["--release-log", str(self.release_log), "--skip-browser"])
        self.assertEqual(0, status)
        payload = json.loads(output.getvalue())
        self.assertEqual("limited", payload["status"])
        self.assertEqual("skipped_by_request", payload["browser"]["status"])
        browser.assert_not_called()
        for private in (self.secret, self.token, self.configuration["SERVER_HOST"]):
            self.assertNotIn(private, output.getvalue())


if __name__ == "__main__":
    unittest.main()
