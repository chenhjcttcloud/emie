"""Exercise public HTTPS verification without contacting external services."""

from contextlib import redirect_stdout
import importlib.util
import io
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit


SCRIPT = Path(__file__).resolve().parents[1] / "check-public-https.py"
SPEC = importlib.util.spec_from_file_location("check_public_https", SCRIPT)
CHECK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECK)

TARGET = "https://example.com:9001/"
HK = "hk1.node.check-host.net"
PL = "pl1.node.check-host.net"
CREATED = 1794362855
REPORT = "https://check-host.net/check-report/abc123"


class PublicHttpsCheckTest(unittest.TestCase):
    def setUp(self):
        self.elapsed = 0
        clock = SimpleNamespace(
            monotonic=lambda: self.elapsed,
            time=lambda: CREATED + self.elapsed,
            sleep=self.advance_clock,
        )
        clock_patch = patch.object(CHECK, "time", clock)
        clock_patch.start()
        self.addCleanup(clock_patch.stop)
        self.start = {
            "ok": 1,
            "request_id": "abc123",
            "nodes": {
                HK: ["hk", "Hong Kong", "Hong Kong", "141.98.234.68", "AS207713"],
                PL: ["pl", "Poland", "Warsaw", "8.8.4.4", "AS15169"],
            },
        }
        self.probe = {
            "command": "http",
            "host": TARGET,
            "created": CREATED,
            "results": {
                HK: [[1, 1.41, "Server: openresty", "200", "8.8.8.8"]],
                PL: [[1, 0.64, "Server: openresty", "200", "8.8.8.8"]],
            },
        }

    def advance_clock(self, seconds):
        self.elapsed += seconds

    def run_cli(self, url=TARGET, phase="preflight"):
        output = io.StringIO()
        with redirect_stdout(output):
            status = CHECK.main(["--url", url, "--phase", phase])
        return status, output.getvalue().strip()

    def test_requires_two_external_200_responses_for_exact_https_root(self):
        with patch.object(CHECK, "fetch_json", side_effect=[self.start, self.probe]) as fetch:
            status, output = self.run_cli("https://EXAMPLE.com:9001", "post-release")
        self.assertEqual(0, status)
        self.assertEqual(f"external_https_status=passed phase=post-release report={REPORT}", output)
        self.assertEqual(2, fetch.call_count)
        request = urlsplit(fetch.call_args_list[0].args[0])
        self.assertEqual("/check-http", request.path)
        self.assertEqual({"host": [TARGET], "max_nodes": ["2"], "node": [HK, PL]}, parse_qs(request.query))
        self.assertEqual("/check-result-extended/abc123", fetch.call_args_list[1].args[0])

    def test_one_completed_non_200_fails_even_if_the_other_node_passes(self):
        for flag, code in ((0, "503"), (1, "301")):
            with self.subTest(code=code):
                self.probe["results"][PL] = [[flag, 0.64, "ignored remote message", code, "8.8.8.8"]]
                with patch.object(CHECK, "fetch_json", side_effect=[self.start, self.probe]):
                    status, output = self.run_cli()
                self.assertEqual(1, status)
                self.assertEqual(
                    f"external_https_status=failed phase=preflight report={REPORT} node={PL} http_status={code}",
                    output,
                )

    def test_200_without_a_public_probe_address_is_unavailable(self):
        for address in ([], [None], ["192.168.200.51"], ["::ffff:127.0.0.1"]):
            with self.subTest(address=address):
                self.probe["results"][PL] = [[1, 0.64, "OK", "200", *address]]
                with patch.object(CHECK, "fetch_json", side_effect=[self.start, self.probe]):
                    status, output = self.run_cli()
                self.assertEqual(1, status)
                self.assertIn("external_https_status=unavailable phase=preflight", output)

    def test_wrong_host_stale_result_missing_node_and_invalid_result_fail_closed(self):
        cases = (
            {"host": "https://example.com/"},
            {"created": CREATED - 120},
            {"created": CREATED + 120},
            {"results": {HK: self.probe["results"][HK]}},
            {"results": {HK: self.probe["results"][HK], PL: [[1, 0.2, "OK", 200, "8.8.8.8"]]}},
        )
        for changes in cases:
            with self.subTest(changes=changes):
                with patch.object(CHECK, "fetch_json", side_effect=[self.start, {**self.probe, **changes}]):
                    status, output = self.run_cli()
                self.assertEqual(1, status)
                self.assertIn("external_https_status=unavailable phase=preflight", output)

    def test_malformed_api_json_is_unavailable(self):
        opener = Mock()
        opener.open.return_value = io.BytesIO(b"{not valid json}")
        with patch.object(CHECK.urllib.request, "build_opener", return_value=opener):
            status, output = self.run_cli()
        self.assertEqual(1, status)
        self.assertEqual("external_https_status=unavailable phase=preflight reason=invalid_api_response", output)

    def test_pending_node_times_out_within_the_probe_budget(self):
        self.probe["results"][PL] = None

        def pending_response(path, _timeout):
            return self.start if path.startswith("/check-http?") else self.probe

        with patch.object(CHECK, "fetch_json", side_effect=pending_response) as fetch:
            status, output = self.run_cli()
        self.assertEqual(1, status)
        self.assertEqual(CHECK.CHECK_TIMEOUT_SECONDS, self.elapsed)
        self.assertTrue(all(0 < call.args[1] <= CHECK.REQUEST_TIMEOUT_SECONDS for call in fetch.call_args_list))
        self.assertEqual(f"external_https_status=unavailable phase=preflight report={REPORT} reason=probe_timeout", output)

    def test_invalid_urls_never_reach_the_api_or_appear_in_output(self):
        for url in (
            "https://fixture:fixture-password@example.com/",
            "https://192.168.200.51:9001/",
            "https://[::ffff:127.0.0.1]/",
            "https://server.local/",
            "http://example.com:9001/",
            "https://example.com:9001/private",
            "https://example.com:9001/?token=fixture-token",
            "https://example.com:9001/#fragment",
            "https://example.com:99999/",
        ):
            with self.subTest(url=url), patch.object(CHECK, "fetch_json") as fetch:
                status, output = self.run_cli(url)
                self.assertEqual(1, status)
                self.assertEqual("external_https_status=unavailable phase=preflight reason=invalid_url", output)
                fetch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
