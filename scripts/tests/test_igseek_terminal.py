from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import pty
import select
import subprocess
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "igseek-terminal.py"
SPEC = importlib.util.spec_from_file_location("igseek_terminal", SCRIPT)
CLI = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = CLI
SPEC.loader.exec_module(CLI)
ID = "00000000-0000-4000-8000-000000000001"
TOKEN = "fixture_" + "a" * 35


def offer(kind="disk_space", status="queued"):
    return {"id": ID, "kind": kind, "status": status,
            "expiresAt": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat().replace("+00:00", "Z")}


def initialize(project):
    git = CLI.system_executable("git")
    env = dict(CLI.GIT_ENV)
    for args in (("init", "-q"), ("add", "tracked.txt"),
                 ("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "base")):
        subprocess.run((git, *args), cwd=project, env=env, check=True, stdout=subprocess.DEVNULL)
    (project / "tracked.txt").write_text("modified\n", encoding="utf-8")
    (project / "ignore-me.txt").write_text("not tracked\n", encoding="utf-8")


class ConnectorFixture:
    def __init__(self, value=None, fail_once=False):
        self.value = value
        self.fail_once = fail_once
        self.calls = []

    def call(self, action, **data):
        self.calls.append({"action": action, **data})
        if action == "task_next":
            return {"task": self.value}
        if data.get("status") == "completed" and self.fail_once:
            self.fail_once = False
            raise CLI.ApiError(503)
        return {}


class TerminalTests(unittest.TestCase):
    def test_strict_origin_task_and_output(self):
        for origin in ("http://example.test", "https://user:pass@example.test", "https://example.test/path",
                       "https://example.test?", "https://example.test#x", "https://example.test:0"):
            with self.assertRaises(CLI.LocalError):
                CLI.connector_origin(origin)
        self.assertEqual(CLI.connector_origin("http://127.0.0.1:99/"), "http://127.0.0.1:99")
        self.assertEqual(CLI.connector_origin("https://example.test/"), "https://example.test")
        for extra in ({"command": "ignored"}, {"kind": "arbitrary"}, {"path": "/tmp"}, {"id": "bad-id"}):
            with self.assertRaises(CLI.LocalError):
                CLI.safe_offer({"task": {**offer(), **extra}})
        self.assertNotIn(chr(27), CLI.text_for_screen("ok" + chr(27) + "[H"))
        self.assertNotIn(chr(0x202e), CLI.text_for_screen("text" + chr(0x202e)))

    def test_actual_git_and_df_fixed_commands(self):
        self.assertEqual(set(CLI.local_actions(None)), {"disk_space"})
        disk = CLI.local_actions(None)["disk_space"]
        self.assertEqual(disk.argv[1:], ("-h", "--", "/"))
        self.assertEqual(disk.cwd, Path("/"))
        self.assertIn("Avail", CLI.perform("disk_space", disk))
        with tempfile.TemporaryDirectory() as d:
            project = Path(d)
            (project / "tracked.txt").write_text("base\n", encoding="utf-8")
            initialize(project)
            original = (project / ".git/index").read_bytes()
            action = CLI.local_actions(project)["git_status"]
            self.assertEqual(CLI.perform("git_status", action), " M tracked.txt\n")
            self.assertEqual((project / ".git/index").read_bytes(), original)
            with patch.object(CLI, "MAX_RESULT", 4), self.assertRaises(CLI.LocalError):
                CLI.perform("git_status", action)

    def test_granted_caps_do_not_enable_additional_actions(self):
        actions = CLI.local_actions(Path("/tmp"))
        connector = SimpleNamespace(call=lambda _: {"state": "paired", "capabilities": ["disk_space"]})
        self.assertEqual(list(CLI.paired_actions(connector, actions)), ["disk_space"])
        connector = SimpleNamespace(call=lambda _: {"state": "paired", "capabilities": ["save_text"]})
        with self.assertRaises(CLI.LocalError):
            CLI.paired_actions(connector, actions)

    def test_decline_stale_no_project_and_private_result(self):
        value = offer()
        task = CLI.safe_offer({"task": value})
        action = CLI.local_actions(None)["disk_space"]
        fake = ConnectorFixture(value)
        CLI.handle_offer(fake, task, action, ask=lambda _: "", say=lambda _: None, run=lambda *_: self.fail("unapproved"))
        self.assertEqual([x.get("status") for x in fake.calls], ["awaiting_confirmation", "cancelled"])
        fake = ConnectorFixture({**value, "kind": "git_status"})
        CLI.handle_offer(fake, task, action, ask=lambda _: "run", say=lambda _: None, run=lambda *_: self.fail("stale"))
        self.assertEqual(len(fake.calls), 2)
        fake = ConnectorFixture()
        CLI.handle_offer(fake, task, None, ask=lambda _: self.fail("unexpected prompt"), say=lambda _: None)
        self.assertEqual(fake.calls[-1]["status"], "cancelled")
        fake = ConnectorFixture(value)
        answers = iter(("run", ""))
        CLI.handle_offer(fake, task, action, ask=lambda _: next(answers), say=lambda _: None, run=lambda *_: "private status")
        self.assertNotIn("private status", json.dumps(fake.calls))
        self.assertEqual(fake.calls[-1]["status"], "cancelled")

    def test_retry_receipt_without_running_twice(self):
        value = offer()
        task = CLI.safe_offer({"task": value})
        action = CLI.local_actions(None)["disk_space"]
        fake = ConnectorFixture(value, fail_once=True)
        ran = []
        answers = iter(("run", "send", "retry"))
        CLI.handle_offer(fake, task, action, ask=lambda _: next(answers), say=lambda _: None, run=lambda *_: ran.append(1) or "result")
        self.assertEqual(ran, [1])
        self.assertEqual(fake.calls[-2], fake.calls[-1])
        self.assertEqual(fake.calls[-1]["result"], {"output": "result"})

    def test_trust_needs_two_local_consents_and_expires(self):
        flags = SimpleNamespace(trust_run=True, trust_share=True)
        actions = CLI.local_actions(None)
        say = lambda _: None
        options = iter(("trust these actions", ""))
        trust = CLI.enable_trust(flags, actions, "https://igseek.example", ask=lambda _: next(options), say=say)
        self.assertFalse(trust.share_results)
        options = iter(("trust these actions", "share this session"))
        trust = CLI.enable_trust(flags, actions, "https://igseek.example", ask=lambda _: next(options), say=say)
        self.assertTrue(trust.share_results)
        self.assertLessEqual(trust.deadline-time.monotonic(), 1_800)
        task_value = offer()
        task = CLI.safe_offer({"task": task_value})
        fake = ConnectorFixture(task_value)
        CLI.handle_offer(fake, task, actions["disk_space"], ask=lambda _: self.fail("authorized trust"), say=say,
                         run=lambda *_: "result", trust=trust)
        self.assertEqual(fake.calls[-1]["result"], {"output": "result"})
        fake = ConnectorFixture(task_value)
        CLI.handle_offer(fake, task, actions["disk_space"], say=say,
                         run=lambda *_: self.fail("expired trust"), trust=CLI.LocalTrust(time.monotonic()-1, True))
        self.assertEqual(fake.calls, [])


class TerminalPTYTest(unittest.TestCase):
    def test_pty_real_disk_space_and_second_consent(self):
        self._round_trip("disk_space")

    def test_pty_real_git_and_second_consent(self):
        self._round_trip("git_status")

    def _round_trip(self, kind):
        fixture = offer(kind)
        events = []
        completed = threading.Event()

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_POST(self):
                if self.headers.get("X-IGseek-Device-Token") == "R" * 43:
                    events.append({"redirect-attempt": self.path})
                    self.send_response(307)
                    self.send_header("Location", "/token-must-not-follow")
                    self.end_headers()
                    return
                raw = self.rfile.read(int(self.headers["Content-Length"]))
                body = json.loads(raw)
                if self.path != CLI.API or self.headers.get("X-IGseek-Device-Token") != TOKEN:
                    self.send_error(401)
                    return
                events.append(body)
                if body["action"] == "pair_status":
                    value = {"state": "paired", "deviceId": ID, "capabilities": [kind]}
                elif body["action"] == "task_next":
                    value = {"task": None if completed.is_set() else fixture}
                else:
                    value = {}
                    if body["status"] == "awaiting_confirmation":
                        fixture["status"] = "awaiting_confirmation"
                    if body["status"] == "completed":
                        completed.set()
                response = json.dumps(value).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(response)))
                self.end_headers()
                self.wfile.write(response)

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with self.assertRaises(CLI.ApiError) as rejected:
            CLI.Connector("http://127.0.0.1:%s" % server.server_port, "R" * 43).call("pair_status")
        self.assertEqual(rejected.exception.status, 307)
        self.assertEqual(events, [{"redirect-attempt": CLI.API}])
        events.clear()
        project = tempfile.TemporaryDirectory()
        self.addCleanup(project.cleanup)
        argv = (sys.executable, "-B", str(SCRIPT), "--origin", "http://127.0.0.1:%s" % server.server_port)
        if kind == "git_status":
            path = Path(project.name)
            (path / "tracked.txt").write_text("base\n", encoding="utf-8")
            initialize(path)
            argv += ("--project", project.name)
        parent, child = pty.openpty()
        process = subprocess.Popen(argv, stdin=child, stdout=child, stderr=child, start_new_session=True)
        os.close(child)
        self.addCleanup(os.close, parent)
        self.addCleanup(process.wait, 5)
        self.addCleanup(process.kill)
        transcript = bytearray()

        def wait_for(needle):
            until = time.monotonic() + 8
            while needle not in transcript:
                if time.monotonic() >= until:
                    self.fail("Missing %r in PTY transcript: %r" % (needle, transcript))
                if select.select([parent], [], [], 0.1)[0]:
                    transcript.extend(os.read(parent, 8192))
        wait_for(b"token (hidden): ")
        self.assertFalse(events)
        os.write(parent, TOKEN.encode() + b"\n")
        wait_for(b"Type run to execute this once")
        self.assertFalse(any(e.get("status") == "completed" for e in events))
        os.write(parent, b"run\n")
        wait_for(b"Type send to share this exact output")
        self.assertFalse(any(e.get("status") == "completed" for e in events))
        self.assertNotIn(TOKEN.encode(), transcript)
        self.assertIn(b" M tracked.txt" if kind == "git_status" else b"Avail", transcript)
        os.write(parent, b"send\n")
        self.assertTrue(completed.wait(5))
        wait_for(b"Status sent to IGseek.")
        receipt = next(event for event in events if event.get("status") == "completed")
        self.assertEqual(receipt["detail"], "terminal_exit")
        self.assertIn(" M tracked.txt" if kind == "git_status" else "Avail", receipt["result"]["output"])
        self.assertNotIn(TOKEN, json.dumps(events))


if __name__ == "__main__":
    unittest.main()
