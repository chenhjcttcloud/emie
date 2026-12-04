#!/usr/bin/env python3
"""Verify a completed release using read-only remote checks and browser requests."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import ssl
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
ASSETS = (
    "index.html", "css/app.css", "js/bootstrap.js", "js/core-runtime.js", "js/core-auth.js",
    "js/core-shell.js", "js/dashboard-projects.js", "js/dashboard-designer.js",
    "js/project-detail.js", "js/project-tasks.js", "js/dashboard-home.js",
    "js/material-market.js", "js/business-assistant.js", "js/core-identity.js", "js/event-runtime.js",
)
LOG_FIELDS = ("target_sha", "jar_sha", "backup_dir", "old_container", "target_version")
REMOTE_CHECKS = frozenset({
    "configuration", "containers", "release", "health", "jar", "backup", "startup_logs", "internal_assets", "flyway",
})
CONFIG_FIELDS = (
    "SERVER_ROLE", "SERVER_HOST", "SERVER_USER", "SERVER_PORT", "SERVER_PASSWORD",
    "SERVER_SUDO_PASSWORD", "SERVER_PUBLIC_URL", "SERVER_DEPLOY_DIR", "SERVER_INSECURE_TLS",
    "SERVER_MYSQL_CONTAINER", "SERVER_REDIS_CONTAINER",
)


class VerificationError(Exception):
    def __init__(self, code, *, failed_check=None):
        super().__init__(code)
        self.failed_check = failed_check


REMOTE_SCRIPT = r'''
import base64
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

phase = "configuration"

def run(*arguments, timeout=15, combined=False):
    result = subprocess.run(arguments, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError("remote check failed")
    return (result.stdout + (result.stderr if combined else "")).strip()

def require(value):
    if not value:
        raise RuntimeError("remote check failed")

def read_http(path, token=None):
    headers = {"X-Auth-Token": token} if token else {}
    request = urllib.request.Request("http://127.0.0.1:8080" + path, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, response.read(16 * 1024 * 1024 + 1)
    except urllib.error.HTTPError as error:
        return error.code, b""

def hash_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def container_name(rows, image, configured=None):
    if configured:
        return configured
    matches = [row.split("\t", 1)[0] for row in rows if image in row.split("\t", 1)[-1].lower()]
    require(len(matches) == 1)
    return matches[0]

def existing_admin_session(rows, env, parameters):
    try:
        name = container_name(rows, "redis", parameters.get("redis_container"))
        database = env.get("SPRING_DATA_REDIS_DATABASE", "0")
        require(re.fullmatch(r"[0-9]+", database))
        redis = ["docker", "exec", "-e", "REDISCLI_AUTH=" + env.get("SPRING_DATA_REDIS_PASSWORD", ""),
                 name, "redis-cli", "--no-auth-warning", "--json", "-n", database]
        cursor = "0"
        deadline = time.monotonic() + 20
        for _ in range(4):
            if time.monotonic() >= deadline:
                break
            cursor, keys = json.loads(run(*redis, "SCAN", str(cursor), "MATCH", "designpm:session:*", "COUNT", "100", timeout=5))
            keys = [key for key in keys if re.fullmatch(r"designpm:session:[0-9a-f]{64}", key)][:100]
            values = json.loads(run(*redis, "MGET", *keys, timeout=5)) if keys else []
            for key, value in zip(keys, values):
                if time.monotonic() >= deadline:
                    break
                try:
                    session = json.loads(value) if value else {}
                    expires = float(session.get("expiresAt", 0))
                except (ValueError, TypeError):
                    continue
                if session.get("role") != "admin" or 0 < expires <= time.time() * 1000:
                    continue
                token = key[len("designpm:session:"):]
                status, body = read_http("/api/auth/me", token)
                if status == 200 and json.loads(body).get("role") == "admin":
                    return token
            if str(cursor) == "0":
                break
    except Exception:
        pass
    return None

try:
    parameters = json.loads(base64.b64decode(sys.argv[1]))
    deploy = pathlib.Path(parameters["deploy"])
    phase = "containers"
    app, preview, previous = json.loads(run("docker", "inspect", "emie-app", "emie-preview-converter", parameters["old_container"]))
    require(app["State"]["Status"] == "running" and app["State"]["Running"])
    require(app["RestartCount"] == 0 and not app["State"]["OOMKilled"])
    require(preview["State"]["Running"] and not preview["State"]["OOMKilled"])
    require(previous["State"]["Status"] == "exited")
    env = dict(value.split("=", 1) for value in app["Config"]["Env"] if "=" in value)
    require(env.get("SPRING_PROFILES_ACTIVE") == "prod")
    require(env.get("APP_VERSION") == parameters["target_version"])
    phase = "release"
    require((deploy / "release-sha.txt").read_text().strip() == parameters["target_sha"])
    phase = "health"
    status, body = read_http("/actuator/health")
    require(status == 200 and json.loads(body).get("status") == "UP")
    status, body = read_http("/api/admin/public-config")
    require(status == 200 and json.loads(body).get("system.version") == parameters["target_version"])
    phase = "jar"
    mount = next(value for value in app["Mounts"] if value["Destination"] == "/app/app.jar")
    require(pathlib.Path(mount["Source"]) == deploy / "releases" / parameters["target_sha"] / "app.jar")
    require(hash_file(pathlib.Path(mount["Source"])) == parameters["jar_sha"])
    require(run("docker", "exec", "emie-app", "sha256sum", "/app/app.jar").split()[0] == parameters["jar_sha"])
    phase = "backup"
    backup = pathlib.Path(parameters["backup_dir"]) / "designpm.sql.gz"
    require(backup.is_file() and backup.stat().st_size > 1024)
    run("gzip", "-t", str(backup), timeout=25)
    require((backup.parent / "release-sha.txt").is_file())
    phase = "startup_logs"
    logs = run("docker", "logs", "--since", app["State"]["StartedAt"], "emie-app", timeout=25, combined=True)
    error_count = len(re.findall(r"\bERROR\b|APPLICATION FAILED TO START|\b(?:java\.lang\.)?OutOfMemoryError(?=[:\s]|$)", logs))
    require(error_count == 0)
    phase = "internal_assets"
    for relative, expected in parameters["assets"].items():
        path = "/" if relative == "index.html" else "/" + relative
        status, content = read_http(path)
        require(status == 200 and hashlib.sha256(content).hexdigest() == expected)
    phase = "flyway"
    rows = run("docker", "ps", "--format", "{{.Names}}\t{{.Image}}").splitlines()
    mysql_name = container_name(rows, "mysql", parameters.get("mysql_container"))
    mysql = ["docker", "exec", "-e", "MYSQL_PWD=" + env["DESIGNPM_DB_PASSWORD"], mysql_name,
             "mysql", "-N", "-B", "-u" + env["DESIGNPM_DB_USER"], env["DESIGNPM_DB_NAME"], "-e"]
    migration = run(*mysql, "SELECT version FROM flyway_schema_history WHERE success=1 AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1; SELECT COUNT(*) FROM flyway_schema_history WHERE success=0;").splitlines()
    require(len(migration) == 2 and re.fullmatch(r"[0-9]+(?:[._][0-9]+)*", migration[0]) and migration[1] == "0")
    flyway = migration[0]
    comparison = "reported"
    if parameters.get("preflight_flyway_version"):
        before = tuple(map(int, re.split(r"[._]", parameters["preflight_flyway_version"])))
        after = tuple(map(int, re.split(r"[._]", flyway)))
        require(after >= before)
        comparison = "unchanged" if after == before else "advanced"
    token = existing_admin_session(rows, env, parameters) if parameters["need_browser_token"] else None
    checks = dict(containers=True, restartCount=app["RestartCount"], oomKilled=False,
                  previewRestartCount=int(preview["RestartCount"]), previousContainerStopped=True,
                  releaseMatches=True, health=True, jarMatches=True, backupValid=True,
                  backupBytes=backup.stat().st_size, startupErrorCount=error_count,
                  assetsMatch=True, flywayVersion=flyway, flywayComparison=comparison)
    print(json.dumps({"ok": True, "checks": checks, "browser_token": token}))
except Exception:
    print(json.dumps({"ok": False, "failedCheck": phase}))
    sys.exit(1)
'''


def require(value, code):
    if not value:
        raise VerificationError(code)


def release_parameters(path):
    text = path.read_text()
    values = {}
    for name, value in re.findall(r"\b(" + "|".join((*LOG_FIELDS, "preflight_flyway_version")) + r")=([^\s]+)", text):
        require(name not in values or values[name] == value, "release_log_conflicts")
        values[name] = value
    require(all(name in values for name in LOG_FIELDS), "release_log_incomplete")
    require(re.fullmatch(r"[0-9a-f]{40}", values["target_sha"]), "release_sha_invalid")
    require(re.fullmatch(r"[0-9a-f]{64}", values["jar_sha"]), "release_jar_sha_invalid")
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", values["target_version"]), "release_version_invalid")
    require(re.fullmatch(r"/[A-Za-z0-9._/-]+", values["backup_dir"]), "release_backup_invalid")
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", values["old_container"]), "release_container_invalid")
    if "preflight_flyway_version" in values:
        require(re.fullmatch(r"[0-9]+(?:[._][0-9]+)*", values["preflight_flyway_version"]), "release_flyway_invalid")
    return values


def production_config(root):
    path = Path(os.environ.get("PRODUCTION_ENV_FILE", str(root / ".server.production.local.env")))
    if not path.is_absolute():
        path = root / path
    if path.is_file():
        result = subprocess.run(
            ["bash", "-c", 'set -ae; source "$1" >/dev/null; env -0', "production-config", str(path)],
            capture_output=True, timeout=10, check=True,
        )
        environment = dict(value.decode().split("=", 1) for value in result.stdout.split(b"\0") if b"=" in value)
    else:
        environment = os.environ
    config = {name: environment.get(name, "") for name in CONFIG_FIELDS}
    config["SERVER_INSECURE_TLS"] = config["SERVER_INSECURE_TLS"] or "false"
    require(config["SERVER_ROLE"] == "production-local", "production_role_invalid")
    require(re.fullmatch(r"[A-Za-z0-9.-]+", config["SERVER_HOST"]), "production_host_invalid")
    require(re.fullmatch(r"[A-Za-z_][A-Za-z0-9_-]*", config["SERVER_USER"]), "production_user_invalid")
    require(config["SERVER_PORT"].isdigit() and 1 <= int(config["SERVER_PORT"]) <= 65535, "production_port_invalid")
    require(config["SERVER_PASSWORD"], "production_password_missing")
    require(re.fullmatch(r"/[A-Za-z0-9._/-]+", config["SERVER_DEPLOY_DIR"]), "production_directory_invalid")
    require(config["SERVER_INSECURE_TLS"] in {"true", "false"}, "production_tls_invalid")
    url = urllib.parse.urlsplit(config["SERVER_PUBLIC_URL"])
    require(url.scheme == "https" and url.hostname and not url.username and not url.password
            and not url.query and not url.fragment and url.path in {"", "/"}, "production_url_invalid")
    for name in ("SERVER_MYSQL_CONTAINER", "SERVER_REDIS_CONTAINER"):
        require(not config[name] or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", config[name]), "production_container_invalid")
    return config


def target_assets(root, target_sha, output):
    queries = "".join(f"{target_sha}:src/main/resources/static/{name}\n" for name in ASSETS)
    result = subprocess.run(["git", "-C", str(root), "cat-file", "--batch"], input=queries.encode(),
                            capture_output=True, timeout=15, check=True)
    position = 0
    hashes = {}
    for name in ASSETS:
        end = result.stdout.find(b"\n", position)
        header = result.stdout[position:end].split()
        require(end >= 0 and len(header) == 3 and header[1] == b"blob" and header[2].isdigit(), "target_asset_missing")
        size = int(header[2])
        require(size <= 16 * 1024 * 1024, "target_asset_too_large")
        start = end + 1
        content = result.stdout[start:start + size]
        require(len(content) == size and result.stdout[start + size:start + size + 1] == b"\n", "target_asset_invalid")
        destination = output / "src/main/resources/static" / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(content)
        hashes[name] = hashlib.sha256(content).hexdigest()
        position = start + size + 1
    return hashes


def remote_checks(config, parameters):
    encoded = base64.b64encode(json.dumps(parameters).encode()).decode()
    command = ["sshpass", "-e", "ssh", "-p", config["SERVER_PORT"],
               "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=8",
               "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=3",
               config["SERVER_USER"] + "@" + config["SERVER_HOST"],
               "sudo -S -p '' python3 -c " + shlex.quote(REMOTE_SCRIPT) + " " + shlex.quote(encoded)]
    result = subprocess.run(command, input=(config["SERVER_SUDO_PASSWORD"] or config["SERVER_PASSWORD"]) + "\n",
                            env={**os.environ, "SSHPASS": config["SERVER_PASSWORD"]},
                            capture_output=True, text=True, timeout=150)
    payload = json.loads(result.stdout)
    require(isinstance(payload, dict), "remote_result_invalid")
    if result.returncode != 0 or payload.get("ok") is not True:
        failed_check = payload.get("failedCheck")
        if not isinstance(failed_check, str) or failed_check not in REMOTE_CHECKS:
            failed_check = None
        raise VerificationError("remote_checks_failed", failed_check=failed_check)
    checks = payload["checks"]
    require(isinstance(checks, dict), "remote_result_invalid")
    names = ("containers", "restartCount", "oomKilled", "previewRestartCount", "previousContainerStopped",
             "releaseMatches", "health", "jarMatches", "backupValid", "backupBytes", "startupErrorCount",
             "assetsMatch", "flywayVersion", "flywayComparison")
    require(set(checks) == set(names), "remote_result_invalid")
    require(all(isinstance(checks[name], (bool, int)) for name in names if name not in {"flywayVersion", "flywayComparison"}), "remote_result_invalid")
    require(all(checks[name] is True for name in ("containers", "previousContainerStopped", "releaseMatches", "health",
                "jarMatches", "backupValid", "assetsMatch")) and checks["restartCount"] == 0
            and checks["oomKilled"] is False and checks["startupErrorCount"] == 0
            and checks["backupBytes"] > 1024 and checks["previewRestartCount"] >= 0, "remote_result_invalid")
    require(re.fullmatch(r"[0-9]+(?:[._][0-9]+)*", checks["flywayVersion"])
            and checks["flywayComparison"] in {"reported", "unchanged", "advanced"}, "remote_result_invalid")
    token = payload.get("browser_token")
    require(token is None or re.fullmatch(r"[0-9a-f]{64}", token), "remote_session_invalid")
    return checks, token


def tls_context(config):
    context = ssl.create_default_context()
    if config["SERVER_INSECURE_TLS"] == "true":
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
    return context


def public_assets(config, hashes):
    context = tls_context(config)
    origin = config["SERVER_PUBLIC_URL"].rstrip("/")

    def check(item):
        name, expected = item
        path = "/" if name == "index.html" else "/" + name
        request = urllib.request.Request(origin + path, headers={"Cache-Control": "no-cache"}, method="GET")
        with urllib.request.urlopen(request, timeout=15, context=context) as response:
            require(response.status == 200 and hashlib.sha256(response.read(16 * 1024 * 1024 + 1)).hexdigest() == expected,
                    "public_asset_mismatch")

    with ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(check, hashes.items()))
    return {"matched": True, "count": len(hashes)}


def browser_smoke(config, parameters, token, source):
    environment = {**os.environ, "EMIE_VERIFY_URL": config["SERVER_PUBLIC_URL"], "EMIE_VERIFY_TOKEN": token or "",
                   "EMIE_VERIFY_VERSION": parameters["target_version"], "EMIE_VERIFY_SOURCE_ROOT": str(source),
                   "EMIE_VERIFY_INSECURE_TLS": config["SERVER_INSECURE_TLS"]}
    result = subprocess.run(["node", str(ROOT / "scripts/modal-e2e/production-smoke.mjs")], env=environment,
                            capture_output=True, text=True, timeout=100)
    payload = json.loads(result.stdout)
    require(result.returncode == 0 and payload.get("ok") is True and payload.get("status") in {"passed", "limited"},
            "browser_checks_failed")
    require(payload.get("businessWriteAttempted") == 0 and payload.get("otherWriteAttempted") == 0
            and payload.get("pageErrorCount") == 0, "browser_read_only_failed")
    require(token or (payload.get("status") == "limited" and payload.get("authenticatedStatus") == "skipped_no_session"),
            "browser_session_result_invalid")
    require(not token or (payload.get("status") == "passed" and payload.get("authenticatedStatus") == "passed"
            and payload.get("authenticatedDashboardReady") is True), "browser_session_result_invalid")
    allowed = {"ok", "status", "authenticatedStatus", "anonymousLoginReady", "authenticatedDashboardReady",
               "versionMatches", "assets", "businessWriteAttempted", "otherWriteAttempted", "pageErrorCount",
               "blockedExternalRequests", "blockedSensitiveReads"}
    return {name: value for name, value in payload.items() if name in allowed}


def main(arguments=None):
    parser = argparse.ArgumentParser(description="只读验收已完成的生产发布")
    parser.add_argument("--release-log", required=True, type=Path)
    parser.add_argument("--skip-browser", action="store_true", help="跳过浏览器，结果标记为有限验收")
    args = parser.parse_args(arguments)
    result = {"ok": False, "status": "failed"}
    phase = "release_log"
    try:
        parameters = release_parameters(args.release_log)
        phase = "production_configuration"
        config = production_config(ROOT)
        parameters.update(deploy=config["SERVER_DEPLOY_DIR"], need_browser_token=not args.skip_browser)
        for key, name in (("SERVER_MYSQL_CONTAINER", "mysql_container"), ("SERVER_REDIS_CONTAINER", "redis_container")):
            if config[key]:
                parameters[name] = config[key]
        with tempfile.TemporaryDirectory(prefix="emie-production-verification-") as temporary:
            phase = "target_assets"
            source = Path(temporary)
            parameters["assets"] = target_assets(ROOT, parameters["target_sha"], source)
            phase = "remote_checks"
            checks, token = remote_checks(config, parameters)
            result["remote"] = checks
            phase = "public_assets"
            result["publicAssets"] = public_assets(config, parameters["assets"])
            phase = "browser"
            result["browser"] = {"status": "skipped_by_request"} if args.skip_browser else browser_smoke(config, parameters, token, source)
        result.update(ok=True, status="passed" if result["browser"]["status"] == "passed" else "limited",
                      release={"sha": parameters["target_sha"], "version": parameters["target_version"]})
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, VerificationError) as error:
        result["failedPhase"] = phase
        if isinstance(error, VerificationError) and error.failed_check in REMOTE_CHECKS:
            result["failedCheck"] = error.failed_check
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
