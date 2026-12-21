#!/usr/bin/env python3
"""Foreground, local-consent Linux receiver for IGseek disk space and tracked Git status."""

import argparse
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
import getpass
import json
import os
from pathlib import Path
import re
import selectors
import shlex
import signal
import ssl
import stat
import subprocess
import sys
import tempfile
import time
from urllib import error, parse, request
import warnings

API = "/api/device-connector"
POLL_SECONDS = 3
MAX_RESULT = 16 * 1024
MAX_REPLY = 32 * 1024
RUN_SECONDS = 8
TRUST_SECONDS = 30 * 60
TERMINAL_KINDS = ("git_status", "disk_space")
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}\Z")
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\Z", re.I)
DISK_ARGS = ("-h", "--", "/")
GIT_ARGS = (
    "--no-pager", "--no-optional-locks", "-c", "protocol.allow=never",
    "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
    "-c", "core.attributesFile=/dev/null", "-c", "core.quotePath=true",
    "-c", "core.untrackedCache=false", "-c", "submodule.recurse=false",
    "-c", "status.submoduleSummary=false", "status", "--porcelain=v1",
    "--untracked-files=no", "--ignore-submodules=all", "--no-renames",
)
GIT_ENV = {
    "PATH": "/usr/bin:/bin", "LC_ALL": "C", "GIT_ATTR_NOSYSTEM": "1",
    "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_SYSTEM": "/dev/null", "GIT_CONFIG_GLOBAL": "/dev/null",
    "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "GIT_NO_LAZY_FETCH": "1",
}


class LocalError(Exception):
    """Fixed local message; no token, output, or API response body."""


class ApiError(LocalError):
    def __init__(self, status=0):
        self.status = status
        super().__init__("The IGseek connection is unavailable.")


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def connector_origin(value):
    try:
        parts = parse.urlsplit(value)
        host = parts.hostname
        port = parts.port
    except ValueError:
        raise LocalError("Enter an HTTPS origin, without credentials or a path.") from None
    if (not host or parts.username is not None or parts.password is not None
            or parts.path not in ("", "/") or parts.query or parts.fragment
            or any(c in value for c in ("?", "#", "\\"))
            or any(not 33 <= ord(c) <= 126 for c in value) or port == 0
            or (parts.scheme != "https" and not (parts.scheme == "http" and host in ("127.0.0.1", "::1")))):
        raise LocalError("Enter an HTTPS origin. Plain HTTP is only allowed on test loopback.")
    return parse.urlunsplit((parts.scheme, parts.netloc, "", "", ""))


class Connector:
    def __init__(self, origin, token):
        if not TOKEN.fullmatch(token):
            raise LocalError("Invalid receiving token. Paste the token shown by the terminal pairing screen.")
        self.__token = token
        self.__url = connector_origin(origin) + API
        self.__opener = request.build_opener(
            request.ProxyHandler({}), NoRedirect(),
            request.HTTPSHandler(context=ssl.create_default_context()),
        )

    def call(self, action, **data):
        req = request.Request(self.__url, method="POST",
            headers={"X-IGseek-Device-Token": self.__token, "Content-Type": "application/json",
                     "Accept": "application/json", "Cache-Control": "no-store"},
            data=json.dumps({"action": action, **data}, ensure_ascii=False).encode("utf-8"))
        try:
            with self.__opener.open(req, timeout=7) as reply:
                raw = reply.read(MAX_REPLY + 1)
            if len(raw) > MAX_REPLY:
                raise ApiError()
            value = json.loads(raw)
            if not isinstance(value, dict):
                raise ApiError()
            return value
        except error.HTTPError as exc:
            with exc:
                raise ApiError(exc.code) from None
        except (OSError, ValueError):
            raise ApiError() from None


@dataclass(frozen=True)
class Offer:
    id: str
    kind: str
    expires: datetime
    status: str

    def current(self):
        return self.expires > datetime.now(timezone.utc)


def safe_offer(payload):
    item = payload.get("task")
    if item is None and "task" in payload:
        return None
    if (not isinstance(item, dict) or set(item) != {"id", "kind", "status", "expiresAt"}
            or item["kind"] not in TERMINAL_KINDS or item["status"] not in ("queued", "awaiting_confirmation")
            or not isinstance(item["id"], str) or not UUID.fullmatch(item["id"])
            or not isinstance(item["expiresAt"], str)):
        raise LocalError("Unexpected task. No local command was run. Use a Linux terminal pairing token.")
    try:
        expiry_text = item["expiresAt"]
        expires = datetime.fromisoformat(expiry_text[:-1] + "+00:00" if expiry_text.endswith("Z") else expiry_text)
        if expires.tzinfo is None:
            raise ValueError()
    except ValueError:
        raise LocalError("Invalid task expiry. No local command was run.") from None
    return Offer(item["id"], item["kind"], expires, item["status"])


def validate_project(path):
    try:
        project = Path(path).expanduser().resolve(strict=True)
        gitdir = project / ".git"
        if not gitdir.is_dir() or gitdir.is_symlink():
            raise OSError()
        needed = (gitdir / "objects", gitdir / "refs")
        if any(not entry.is_dir() or entry.is_symlink() for entry in needed):
            raise OSError()
        special = (gitdir / "commondir", gitdir / "config.worktree", gitdir / "reftable",
                   gitdir / "objects/info/alternates", gitdir / "objects/info/http-alternates")
        if (any(os.path.lexists(entry) for entry in special)
                or next(gitdir.glob("sharedindex.*"), None)
                or next((gitdir / "objects/pack").glob("*.promisor"), None)):
            raise OSError()
    except (OSError, RuntimeError):
        raise LocalError("Choose the root of a regular local Git checkout. Worktrees, split indexes, alternate stores and partial clones are unsupported.") from None
    return project


def system_executable(name):
    if name not in ("git", "df"):
        raise LocalError("Unsupported system executable.")
    for candidate in (Path("/usr/bin") / name, Path("/bin") / name):
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    raise LocalError("Install the standard Linux system Git and coreutils packages first.")


@dataclass(frozen=True)
class LocalAction:
    name: str
    argv: tuple
    cwd: Path

    def show(self, say):
        say("Action:    " + self.name)
        say("Directory: " + ascii(str(self.cwd)))
        say("Command:   " + shlex.join(self.argv))


def local_actions(project):
    choices = {"disk_space": LocalAction("Disk space on /", (system_executable("df"), *DISK_ARGS), Path("/"))}
    if project is not None:
        choices["git_status"] = LocalAction("Git status (tracked files only)", (system_executable("git"), *GIT_ARGS), project)
    return choices


def copy_metadata(source, destination, limit, required=False):
    """Use only the named regular files; do not follow a metadata symlink."""
    try:
        desc = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        if required:
            raise
        return
    with os.fdopen(desc, "rb") as file:
        meta = os.fstat(file.fileno())
        if not stat.S_ISREG(meta.st_mode) or meta.st_size > limit:
            raise OSError()
        with destination.open("wb") as target:
            # Bound actual reads as well, even if a concurrent process grows the source.
            remaining = limit
            while (chunk := file.read(min(remaining + 1, 128 * 1024))):
                remaining -= len(chunk)
                if remaining < 0:
                    raise OSError()
                target.write(chunk)


@contextmanager
def isolated_gitdir(project):
    project = validate_project(project)
    real = project / ".git"
    with tempfile.TemporaryDirectory(prefix="igseek-git-") as directory:
        view = Path(directory)
        try:
            # The status process never reads the checkout's (potentially executable)
            # Git config, hooks, user/system preferences, or repo-specific filters.
            (view / "config").write_text("[core]\n\trepositoryformatversion = 0\n\tbare = false\n", encoding="ascii")
            copy_metadata(real / "HEAD", view / "HEAD", 4 * 1024, required=True)
            copy_metadata(real / "index", view / "index", 64 * 1024 * 1024)
            copy_metadata(real / "packed-refs", view / "packed-refs", 16 * 1024 * 1024)
            copy_metadata(real / "shallow", view / "shallow", 2 * 1024 * 1024)
            (view / "refs").symlink_to(real / "refs", target_is_directory=True)
            (view / "objects").symlink_to(real / "objects", target_is_directory=True)
        except OSError:
            raise LocalError("The chosen Git metadata cannot be read safely.") from None
        yield view


def text_for_screen(value):
    """No C0/C1, DEL, surrogates, or directional controls in terminal output."""
    return "".join(c if c in "\t\n" or (32 <= ord(c) <= 126) else repr(c)[1:-1] for c in value)


def run_bounded(argv, directory, env):
    popen = dict(cwd=directory, env=env, shell=False, stdin=subprocess.DEVNULL,
                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True)
    with subprocess.Popen(argv, **popen) as child, selectors.DefaultSelector() as selector:
        selector.register(child.stdout, selectors.EVENT_READ)
        result = bytearray()
        end = time.monotonic() + RUN_SECONDS
        try:
            while True:
                remaining = end - time.monotonic()
                if remaining <= 0 or not selector.select(remaining):
                    raise LocalError("Command timed out; no output was sent.")
                chunk = os.read(child.stdout.fileno(), min(MAX_RESULT + 1 - len(result), 4_096))
                if not chunk:
                    break
                result.extend(chunk)
                if len(result) > MAX_RESULT:
                    raise LocalError("Output exceeded 16 KiB; no output was sent.")
            if child.wait(timeout=max(0.01, end - time.monotonic())) != 0:
                raise LocalError("The command did not finish successfully; no output was sent.")
        except subprocess.TimeoutExpired:
            raise LocalError("Command timed out; no output was sent.") from None
        finally:
            if child.poll() is None:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait()
    output = text_for_screen(result.decode("utf-8", "backslashreplace"))
    if len(output.encode("utf-8")) > MAX_RESULT:
        raise LocalError("Output exceeded 16 KiB when displayed safely; no output was sent.")
    return output


def perform(kind, action):
    if kind == "disk_space":
        return run_bounded(action.argv, action.cwd, {"PATH": "/usr/bin:/bin", "LC_ALL": "C"})
    if kind == "git_status":
        with isolated_gitdir(action.cwd) as private:
            env = dict(GIT_ENV, GIT_DIR=str(private), GIT_WORK_TREE=str(action.cwd))
            return run_bounded(action.argv, action.cwd, env)
    raise LocalError("Unsupported task. No local command was run.")


def progress(connector, task, status, **data):
    return connector.call("task_progress", taskId=task.id, status=status, **data)


def still_offered(connector, task):
    fresh = safe_offer(connector.call("task_next"))
    if not fresh or fresh.id != task.id or fresh.kind != task.kind or fresh.expires != task.expires or not fresh.current():
        return False
    progress(connector, task, "awaiting_confirmation")
    return True


@dataclass(frozen=True)
class LocalTrust:
    deadline: float
    share_results: bool = False

    def active(self):
        return time.monotonic() < self.deadline


def enable_trust(options, actions, origin, ask=input, say=print):
    if not options.trust_run:
        return None
    say("Optional trust covers only the actions below, in this terminal for up to 30 minutes. Ctrl+C stops it.")
    for action in actions.values():
        action.show(say)
    say("Connector: " + origin + API)
    if ask("Type trust these actions to skip per-run prompts; Enter for normal prompts: ").strip() != "trust these actions":
        return None
    share = False
    if options.trust_share:
        say("Results can include disk information and private tracked filenames. They go only to the account that paired this terminal.")
        share = ask("Type share this session to allow automatic sharing; Enter to review each result: ").strip() == "share this session"
    return LocalTrust(time.monotonic() + TRUST_SECONDS, share)


def send_receipt(connector, task, ask, say, status, trust=None, **data):
    """Retries report only the previously selected result, never rerun Git."""
    while task.current() and (not trust or trust.active()):
        try:
            progress(connector, task, status, **data)
            say("Status sent to IGseek.")
            return
        except ApiError as exc:
            if exc.status in (401, 403, 404, 409):
                say("IGseek no longer accepts this report. Nothing will be retried.")
                if exc.status in (401, 403):
                    raise
                return
            say("Reporting failed. Git will not be run again.")
            if ask("Type retry to resend the same report; Enter to stop: ").strip() != "retry":
                return


def handle_offer(connector, task, action, ask=input, say=print, run=perform, trust=None):
    if not task.current() or (trust and not trust.active()):
        return
    progress(connector, task, "awaiting_confirmation")
    if action is None:
        say("No project was selected when this companion started. Git status will not run.")
        send_receipt(connector, task, ask, say, "cancelled", trust)
        return
    say("Proposed read-only action.")
    action.show(say)
    if task.kind == "git_status":
        say("The temporary Git metadata view ignores user/repository config, filters and hooks.")
    if not trust and ask("Type run to execute this once; Enter to decline (status only): ").strip() != "run":
        send_receipt(connector, task, ask, say, "cancelled")
        return
    try:
        if not still_offered(connector, task):
            say("The offer expired or was withdrawn. No local command was run.")
            return
    except ApiError as exc:
        say("Could not verify the offer. No local command was run.")
        if exc.status in (401, 403):
            raise
        return
    try:
        if (trust and not trust.active()) or not task.current():
            say("The local trust session or task expired. No command was run.")
            return
        output = run(task.kind, action)
    except (LocalError, OSError) as exc:
        say(str(exc) if isinstance(exc, LocalError) else "The selected command could not be started safely.")
        if trust:
            send_receipt(connector, task, ask, say, "error", trust)
        elif ask("Type send to report failure; Enter to report cancelled. No output will be sent: ").strip() == "send":
            send_receipt(connector, task, ask, say, "error")
        else:
            send_receipt(connector, task, ask, say, "cancelled")
        return
    say("\nLocal preview (review for private details before sharing):")
    say(output if output else "(no tracked changes)")
    if trust and not trust.active():
        say("The local trust session expired. Output was not sent.")
        return
    automatic_share = trust and trust.share_results
    approved = automatic_share or ask("Type send to share this exact output with your IGseek account; Enter to send only a cancelled status: ").strip() == "send"
    if trust and not trust.active():
        say("The local trust session expired. Output was not sent.")
        return
    if approved:
        if automatic_share:
            say("Sharing this output using your current local session permission.")
        send_receipt(connector, task, ask, say, "completed", trust, detail="terminal_exit", result={"output": output})
    else:
        send_receipt(connector, task, ask, say, "cancelled", trust)


def paired_actions(connector, actions):
    session = connector.call("pair_status")
    if session.get("state") != "paired":
        raise LocalError("Confirm the terminal's pairing in IGseek before entering its token.")
    capabilities = session.get("capabilities")
    if (not isinstance(capabilities, list) or not capabilities
            or any(kind not in TERMINAL_KINDS for kind in capabilities)):
        raise LocalError("Use a token generated by the Linux terminal pairing screen.")
    available = {kind: action for kind, action in actions.items() if kind in capabilities}
    if not available:
        raise LocalError("This token does not allow disk space, and no Git project was selected.")
    return available


def receive(connector, actions, trust=None):
    print("Paired and waiting. Keep this terminal open. Ctrl+C stops locally.")
    handled = set()
    while not trust or trust.active():
        task = None
        try:
            task = safe_offer(connector.call("task_next"))
            if task and task.current() and task.id not in handled:
                handled.add(task.id)
                handle_offer(connector, task, actions.get(task.kind), trust=trust)
        except ApiError as exc:
            if exc.status in (401, 403):
                raise LocalError("This terminal token is not authorized. Pair the terminal again.") from None
            print("Connection interrupted. No new command will run until it is verified.")
            time.sleep(10 if exc.status == 429 else POLL_SECONDS)
        time.sleep(POLL_SECONDS)
        # Reconnect instead of ever forgetting a previously handled task in this session.
        if len(handled) >= 1_000:
            raise LocalError("Session limit reached. Reopen the companion to continue.")
    print("Local trusted session expired. Reopen the terminal companion to continue.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", required=True, help="Your IGseek HTTPS origin (not a link or pairing code)")
    parser.add_argument("--project", help="Optional Git checkout root; omit to allow only disk space")
    parser.add_argument("--trust-run", action="store_true", help="Offer 30-minute local permission for the displayed actions")
    parser.add_argument("--trust-share", action="store_true", help="Also offer separate permission to share results automatically")
    options = parser.parse_args(argv)
    if options.trust_share and not options.trust_run:
        parser.error("--trust-share requires --trust-run")
    try:
        if not sys.platform.startswith("linux") or not sys.stdin.isatty() or not sys.stdout.isatty():
            raise LocalError("Open an interactive Linux terminal; redirected or unattended sessions are not supported.")
        origin = connector_origin(options.origin)
        project = validate_project(options.project) if options.project else None
        actions = local_actions(project)
        print("Connector: " + origin + API)
        print("Selected project: " + ascii(str(project)) if project else "No project selected; only disk space on / is available.")
        print("Only paste a token from this IGseek origin. It stays in memory for this session.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            try:
                token = getpass.getpass("Terminal receiving token (hidden): ").strip()
            except getpass.GetPassWarning:
                raise LocalError("Secure token entry unavailable. Open an interactive Linux terminal.") from None
        connector = Connector(origin, token)
        del token
        actions = paired_actions(connector, actions)
        trust = enable_trust(options, actions, origin)
        receive(connector, actions, trust)
    except (KeyboardInterrupt, EOFError):
        print("\nTerminal companion stopped. Revoke the pairing in IGseek if you will not use it again.")
        return 0
    except (LocalError, OSError) as exc:
        print(str(exc) if isinstance(exc, LocalError) else "Could not read the selected project or terminal.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
