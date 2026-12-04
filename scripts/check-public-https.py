#!/usr/bin/env python3
"""Check that independent external nodes can reach the public HTTPS homepage."""

import argparse
import http.client
import ipaddress
import json
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request


API_BASE = "https://check-host.net"
NODES = ("hk1.node.check-host.net", "pl1.node.check-host.net")
CHECK_TIMEOUT_SECONDS = 30
REQUEST_TIMEOUT_SECONDS = 6
POLL_INTERVAL_SECONDS = 2
CLOCK_SKEW_SECONDS = 10
MAX_RESPONSE_BYTES = 32 * 1024
AUTHORITY = re.compile(r"(\[[0-9a-fA-F:.]+\]|[a-zA-Z0-9.-]+)(?::([1-9][0-9]{0,4}))?")
DNS_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
NON_PUBLIC_SUFFIXES = {
    "local", "localhost", "localdomain", "lan", "home", "corp", "internal", "test", "invalid", "example", "onion",
}


class CheckUnavailable(Exception):
    """The probe did not produce a usable result."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def is_public_address(address):
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    return address.is_global and not address.is_multicast and not address.is_reserved


def canonical_https_root(url):
    if not isinstance(url, str) or any(ord(char) < 33 or ord(char) == 127 for char in url):
        raise ValueError("invalid_url")
    if "?" in url or "#" in url:
        raise ValueError("invalid_url")
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        raise ValueError("invalid_url") from None
    authority = AUTHORITY.fullmatch(parts.netloc)
    if parts.scheme != "https" or parts.path not in ("", "/") or not authority:
        raise ValueError("invalid_url")

    hostname, port = authority.groups()
    hostname = hostname.lower()
    if port and int(port) > 65535:
        raise ValueError("invalid_url")
    try:
        address = ipaddress.ip_address(hostname.strip("[]"))
    except ValueError:
        labels = hostname.split(".")
        if (
            len(labels) < 2
            or len(hostname) > 253
            or not all(DNS_LABEL.fullmatch(label) for label in labels)
            or not labels[-1][0].isalpha()
            or labels[-1] in NON_PUBLIC_SUFFIXES
            or labels[-2:] == ["home", "arpa"]
        ):
            raise ValueError("invalid_url") from None
    else:
        if not is_public_address(address):
            raise ValueError("invalid_url")
        hostname = f"[{address}]" if address.version == 6 else str(address)
    return f"https://{hostname}{':' + port if port else ''}/"


def fetch_json(path, timeout):
    try:
        request = urllib.request.Request(API_BASE + path, headers={
            "Accept": "application/json",
            "Cache-Control": "no-cache",
            "User-Agent": "EMIE Production Verification/1.0",
        })
        opener = urllib.request.build_opener(
            NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context())
        )
        with opener.open(request, timeout=timeout) as response:
            payload = response.read(MAX_RESPONSE_BYTES + 1)
        if len(payload) > MAX_RESPONSE_BYTES:
            raise CheckUnavailable("response_too_large")
        return json.loads(payload)
    except urllib.error.HTTPError as error:
        raise CheckUnavailable(f"api_http_{error.code}") from None
    except (OSError, http.client.HTTPException):
        raise CheckUnavailable("api_unreachable") from None
    except (ValueError, RecursionError):
        raise CheckUnavailable("invalid_api_response") from None


def node_failure(node, result):
    if not isinstance(result, list) or len(result) != 1 or not isinstance(result[0], list):
        raise CheckUnavailable("invalid_node_result")
    record = result[0]
    if len(record) not in (4, 5):
        raise CheckUnavailable("invalid_node_result")
    success, elapsed, message, code = record[:4]
    if (
        type(success) is not int
        or success not in (0, 1)
        or type(elapsed) not in (int, float)
        or not 0 <= elapsed < float("inf")
        or not isinstance(message, str)
        or (code is not None and (not isinstance(code, str) or not re.fullmatch(r"[1-5][0-9]{2}", code)))
    ):
        raise CheckUnavailable("invalid_node_result")
    if len(record) == 5 and record[4] is not None:
        address = record[4]
        if not isinstance(address, str) or "%" in address:
            raise CheckUnavailable("invalid_node_result")
        try:
            if not is_public_address(ipaddress.ip_address(address)):
                raise CheckUnavailable("non_public_probe_address")
        except ValueError:
            raise CheckUnavailable("invalid_node_result") from None
    if success != 1 or code != "200":
        return f"node={node} http_status={code or 'none'}"
    if len(record) != 5 or record[4] is None:
        raise CheckUnavailable("missing_probe_address")
    return None


def check_public_https(url):
    report = None
    deadline = time.monotonic() + CHECK_TIMEOUT_SECONDS
    started_at = time.time()

    def request(path):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise CheckUnavailable("probe_timeout")
        result = fetch_json(path, min(remaining, REQUEST_TIMEOUT_SECONDS))
        if time.monotonic() >= deadline:
            raise CheckUnavailable("probe_timeout")
        if not isinstance(result, dict):
            raise CheckUnavailable("invalid_api_response")
        return result

    try:
        query = urllib.parse.urlencode({"host": url, "max_nodes": len(NODES), "node": NODES}, doseq=True)
        start = request("/check-http?" + query)
        request_id = start.get("request_id")
        nodes = start.get("nodes")
        if (
            type(start.get("ok")) is not int
            or start["ok"] != 1
            or not isinstance(request_id, str)
            or not re.fullmatch(r"[a-zA-Z0-9]{1,64}", request_id)
            or not isinstance(nodes, dict)
            or set(nodes) != set(NODES)
        ):
            raise CheckUnavailable("invalid_probe_receipt")
        report = API_BASE + "/check-report/" + request_id

        while True:
            probe = request("/check-result-extended/" + request_id)
            created = probe.get("created")
            results = probe.get("results")
            if (
                probe.get("command") != "http"
                or probe.get("host") != url
                or type(created) is not int
                or not started_at - CLOCK_SKEW_SECONDS <= created <= time.time() + CLOCK_SKEW_SECONDS
                or not isinstance(results, dict)
                or set(results) != set(NODES)
            ):
                raise CheckUnavailable("invalid_probe_result")

            failures = [node_failure(node, results[node]) for node in NODES if results[node] is not None]
            failure = next((failure for failure in failures if failure), None)
            if failure:
                return "failed", report, failure
            if len(failures) == len(NODES):
                return "passed", report, None
            time.sleep(max(0, min(POLL_INTERVAL_SECONDS, deadline - time.monotonic())))
    except CheckUnavailable as error:
        return "unavailable", report, f"reason={error}"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--url", required=True)
    parser.add_argument("--phase", choices=("preflight", "post-release"), required=True)
    args = parser.parse_args(argv)
    try:
        url = canonical_https_root(args.url)
    except ValueError:
        print(f"external_https_status=unavailable phase={args.phase} reason=invalid_url")
        return 1

    status, report, detail = check_public_https(url)
    receipt = [f"external_https_status={status}", f"phase={args.phase}"]
    if report:
        receipt.append(f"report={report}")
    if detail:
        receipt.append(detail)
    print(" ".join(receipt))
    return 0 if status == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
