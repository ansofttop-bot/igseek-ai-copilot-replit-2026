#!/usr/bin/env python3
"""Native APK/draft verification, no publication and no secret access."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile

PACKAGE = "com.igseek.mobile"
REPO = "ansofttop-bot/igseek-ai-copilot-replit-2026"
RELEASE_URL = f"https://github.com/{REPO}/releases/download"
MAX_APK = 100 * 1024 * 1024
HEX = re.compile(r"[0-9a-f]{64}")
COMMIT = re.compile(r"[0-9a-f]{40}")
NAME = re.compile(r"[0-9]{1,6}(?:\.[0-9]{1,6}){1,3}")
ASSET_HOSTS = {"release-assets.githubusercontent.com", "objects.githubusercontent.com"}

def code(raw):
    if not re.fullmatch(r"[1-9][0-9]{0,9}", str(raw)) or int(raw) > 2_100_000_000:
        raise ValueError("Invalid versionCode")
    return int(raw)

def name(raw):
    if not NAME.fullmatch(str(raw)):
        raise ValueError("Invalid stable versionName")
    return raw

def positive_id(raw):
    if not re.fullmatch(r"[1-9][0-9]{0,18}", str(raw)):
        raise ValueError("Invalid numeric identifier")
    return int(raw)

def pin(raw):
    digest = str(raw).strip().lower().replace(":", "")
    if not HEX.fullmatch(digest):
        raise ValueError("Require authorized SHA-256 signer certificate pin")
    return digest

def version(env=os.environ):
    n, v = code(env.get("IGSEEK_EXPECTED_VERSION_CODE")), name(env.get("IGSEEK_EXPECTED_VERSION_NAME"))
    if n < 7:
        raise ValueError("Permanent-package versionCode starts at 7")
    return n, v

def expected(env=os.environ):
    n, v = version(env)
    previous = code(env.get("IGSEEK_ANDROID_RELEASE_PREVIOUS_VERSION_CODE"))
    cert = pin(env.get("IGSEEK_ANDROID_RELEASE_SIGNER_SHA256"))
    if previous < 6 or n <= previous:
        raise ValueError("Version must exceed verified previous baseline (legacy 6 for first permanent APK)")
    return n, v, cert

def identity(commit, run_id):
    if not COMMIT.fullmatch(str(commit)):
        raise ValueError("Require reviewed exact source SHA")
    return commit, positive_id(run_id)

def source(env=os.environ):
    return identity(env.get("GITHUB_SHA"), env.get("GITHUB_RUN_ID"))

def sha(file):
    with file.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def regular(file, limit=MAX_APK):
    if not file.is_file() or file.is_symlink() or not 0 < file.stat().st_size <= limit:
        raise ValueError("Expected bounded regular file")

def command(tool, *args):
    return subprocess.run([str(tool), *args], check=True, capture_output=True, text=True, timeout=120).stdout

def badging(report):
    packages = re.findall(r"^package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'", report, re.M)
    sdk = re.findall(r"^sdkVersion:'([0-9]+)'\s*$", report, re.M)
    if len(packages) != 1 or len(sdk) != 1 or not 24 <= int(sdk[0]) <= 100:
        raise ValueError("Unexpected APK package or minSdk")
    if re.search(r"^application-debuggable(?:\s|$)", report, re.M):
        raise ValueError("Refusing debuggable APK")
    p, c, n = packages[0]
    return p, code(c), name(n), int(sdk[0])

def signer(report):
    if not re.search(r"^Verifies\s*$", report, re.M) or not re.search(r"^Verified using v2 scheme .*: true\s*$", report, re.M):
        raise ValueError("APK v2 signature did not verify")
    if re.findall(r"^Number of signers:\s*([0-9]+)\s*$", report, re.M) != ["1"]:
        raise ValueError("Require one APK signer")
    cert = re.findall(r"^Signer #[0-9]+ certificate SHA-256 digest: ([^\r\n]+)", report, re.M)
    dn = re.findall(r"^Signer #[0-9]+ certificate DN: ([^\r\n]+)", report, re.M)
    alg = re.findall(r"^Signer #[0-9]+ key algorithm:\s*([^\r\n]+)", report, re.M)
    if len(cert) != 1 or len(dn) != 1 or alg != ["RSA"] or re.search(r"\bCN\s*=\s*Android Debug\b", dn[0], re.I):
        raise ValueError("Need one non-debug RSA APK signer")
    return pin(cert[0])

def unsigned(apk):
    regular(apk)
    with zipfile.ZipFile(apk) as z:
        if "AndroidManifest.xml" not in z.namelist() or z.testzip() is not None:
            raise ValueError("Unsigned APK manifest or ZIP check failed")
        if any(re.match(r"^META-INF/(?:[^/]+\.(?:RSA|DSA|EC|SF)|SIG-[^/]+)$", f, re.I) for f in z.namelist()):
            raise ValueError("Refusing pre-signed APK")
        if z.start_dir >= 16:
            with apk.open("rb") as f:
                f.seek(z.start_dir - 16)
                if f.read(16) == b"APK Sig Block 42":
                    raise ValueError("Refusing existing APK signature block")

def inspect(apk, tools, proposed, signed=False):
    regular(apk)
    p, c, v, sdk = badging(command(tools / "aapt", "dump", "badging", str(apk)))
    if (p, c, v) != (PACKAGE, *proposed[:2]):
        raise ValueError("APK package/version mismatch")
    receipt = {"schemaVersion": 1, "packageName": p, "versionCode": c, "versionName": v,
               "minSdk": sdk, "sizeBytes": apk.stat().st_size, "sha256": sha(apk)}
    if signed:
        command(tools / "zipalign", "-c", "-p", "4", str(apk))
        digest = signer(command(tools / "apksigner", "verify", "--verbose", "--print-certs", str(apk)))
        if digest != proposed[2]:
            raise ValueError("APK signer pin mismatch")
        receipt["signerSha256"] = digest
    else:
        unsigned(apk)
    return receipt

def unsigned_receipt(apk, tools, proposed, origin):
    return {**inspect(apk, tools, proposed), "sourceCommit": origin[0], "sourceRunId": origin[1]}

def record_build(apk, tools, directory, env=os.environ):
    regular(apk)
    directory.mkdir()
    target = directory / "unsigned.apk"
    shutil.copyfile(apk, target, follow_symlinks=False)
    receipt = unsigned_receipt(target, tools, version(env), source(env))
    path = directory / "unsigned-receipt.json"
    path.write_text(json.dumps(receipt, sort_keys=True, separators=(",", ":"))+"\n", encoding="utf-8")
    with Path(env["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as f:
        f.write(f"apk_sha256={receipt['sha256']}\nreceipt_sha256={sha(path)}\n")

def verify_build(directory, tools, proposed, env=os.environ):
    if directory.is_symlink() or not directory.is_dir() or {p.name for p in directory.iterdir()} != {"unsigned.apk", "unsigned-receipt.json"}:
        raise ValueError("Expected exact immutable build artifact files")
    path = directory / "unsigned-receipt.json"
    regular(path, 8192)
    apk_pin, receipt_pin = env.get("IGSEEK_UNSIGNED_APK_SHA256", ""), env.get("IGSEEK_UNSIGNED_RECEIPT_SHA256", "")
    if not HEX.fullmatch(apk_pin) or not HEX.fullmatch(receipt_pin) or sha(path) != receipt_pin:
        raise ValueError("Build receipt checksum mismatch")
    actual = unsigned_receipt(directory / "unsigned.apk", tools, proposed[:2], source(env))
    if actual["sha256"] != apk_pin or actual != json.loads(path.read_text()):
        raise ValueError("Unsigned APK or source identity mismatch")
    return actual

def artifact_name(n, v):
    return f"IGseek-{v}-{n}.apk"

def tag(n, v):
    return f"android-v{v}-{n}"

def stage(apk, tools, output, proposed, provenance):
    if output.exists() or output.is_symlink():
        raise ValueError("Need new output directory")
    regular(apk)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        staging = Path(temp)/"verified"
        staging.mkdir()
        target = staging/"signed.apk"
        shutil.copyfile(apk, target, follow_symlinks=False)
        receipt = inspect(target, tools, proposed, signed=True)
        filename = artifact_name(*proposed[:2])
        receipt.update({"candidateOnly": True, "artifactName": filename, "releaseTag": tag(*proposed[:2]),
                        "sourceCommit": provenance["sourceCommit"], "sourceRunId": provenance["sourceRunId"],
                        "unsignedApkSha256": provenance["sha256"]})
        target.rename(staging/filename)
        (staging/"candidate.json").write_text(json.dumps(receipt, indent=2)+"\n", encoding="utf-8")
        staging.rename(output)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def request(path, token, accept="application/vnd.github+json"):
    return urllib.request.build_opener(NoRedirect()).open(urllib.request.Request(
        f"https://api.github.com/repos/{REPO}/{path}", headers={
            "Authorization": f"Bearer {token}", "Accept": accept,
            "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "IGseek-native-release-verifier"}), timeout=45)

def read_json(response):
    with response:
        body = response.read(2_000_001)
    if len(body) > 2_000_000:
        raise ValueError("Release metadata too large")
    return json.loads(body)

def history(proposed, previous, token):
    maximum, stable = 0, {}
    for page in range(1,21):
        releases = read_json(request(f"releases?per_page=100&page={page}", token))
        if not isinstance(releases, list) or not all(isinstance(item, dict) for item in releases):
            raise ValueError("Invalid release history")
        for item in releases:
            t = item.get("tag_name")
            if item.get("draft") is True:
                continue
            if not isinstance(t, str) or not t.startswith("android-v"):
                # A manifest in a non-native release would make latest ambiguous.
                if any(isinstance(a, dict) and a.get("name") == "android-update.json"
                       for a in item.get("assets", [])):
                    raise ValueError("Update manifest found outside versioned native channel")
                continue
            match = re.fullmatch(r"android-v([0-9]{1,6}(?:\.[0-9]{1,6}){1,3})-([1-9][0-9]{0,9})", t)
            if not match or item.get("draft") is not False or type(item.get("prerelease")) is not bool:
                raise ValueError("Unverifiable published native release")
            c = code(match.group(2))
            maximum = max(maximum, c)
            if not item["prerelease"]:
                if c in stable and stable[c] != t:
                    raise ValueError("Conflicting native release versions")
                stable[c] = t
        if len(releases) < 100:
            break
    else:
        raise ValueError("Release history exceeds verification limit")
    if proposed <= maximum or previous < maximum:
        raise ValueError("Proposed code or protected baseline is stale")
    if stable:
        latest = read_json(request("releases/latest", token))
        if not isinstance(latest, dict) or latest.get("tag_name") != stable[max(stable)] or latest.get("draft") is not False or latest.get("prerelease") is not False:
            raise ValueError("Latest release is not newest stable native release; maintainer must repair channel")

def reviewed_run(commit, run_id, token):
    run = read_json(request(f"actions/runs/{run_id}", token))
    if (not isinstance(run, dict) or run.get("id") != run_id or run.get("head_sha") != commit
        or run.get("head_branch") != "main" or run.get("event") != "workflow_dispatch"
        or run.get("status") != "completed" or run.get("conclusion") != "success"
        or str(run.get("path", "")).split("@",1)[0] != ".github/workflows/igseek-android-release.yml"
        or (run.get("head_repository") or {}).get("full_name") != REPO):
        raise ValueError("Reviewed source is not a successful native candidate workflow run")

def verify_existing_tag(t, commit, token):
    # Creating a release with a pre-existing tag ignores target_commitish.
    # An absent tag is normal for a draft; otherwise peel only real tag refs.
    try:
        ref=read_json(request(f"git/ref/tags/{t}",token))
    except urllib.error.HTTPError as error:
        with error:
            if error.code==404:
                return
            raise
    if not isinstance(ref,dict) or ref.get("ref")!=f"refs/tags/{t}":
        raise ValueError("Unexpected release tag reference")
    obj=ref.get("object")
    for _ in range(5):
        if not isinstance(obj,dict) or not COMMIT.fullmatch(str(obj.get("sha"))):
            raise ValueError("Invalid release tag object")
        if obj.get("type")=="commit":
            if obj["sha"]!=commit:
                raise ValueError("Existing native tag does not point to reviewed source")
            return
        if obj.get("type")!="tag":
            break
        annotation=read_json(request("git/tags/"+obj["sha"],token))
        obj=annotation.get("object") if isinstance(annotation,dict) else None
    raise ValueError("Could not verify existing native tag")


def draft_asset(draft, release_id, proposed, commit):
    n, v = proposed[:2]
    filename, t = artifact_name(n,v), tag(n,v)
    url = f"{RELEASE_URL}/{t}/{filename}"
    if not isinstance(draft, dict) or (draft.get("id"), draft.get("tag_name"), draft.get("draft"), draft.get("prerelease"), draft.get("target_commitish")) != (release_id,t,True,False,commit):
        raise ValueError("Expected exact unpublished stable release draft at reviewed commit")
    assets = draft.get("assets")
    if not isinstance(assets,list) or not all(isinstance(item,dict) for item in assets):
        raise ValueError("Invalid draft assets")
    if len(assets) != 1 or assets[0].get("name") != filename:
        raise ValueError("Draft must contain only the exact reviewed APK asset, no other attachments")
    a=assets[0]
    if a.get("browser_download_url")!=url or a.get("state")!="uploaded" or type(a.get("size")) is not int or not 0<a["size"]<=MAX_APK:
        raise ValueError("Invalid draft asset metadata")
    return positive_id(a.get("id")), url, a["size"]

def copy_limited(response, apk):
    count=0
    with apk.open("xb") as f:
        while chunk:=response.read(64*1024):
            count+=len(chunk)
            if count>MAX_APK:
                raise ValueError("APK download too large")
            f.write(chunk)
    if not count:
        raise ValueError("Empty APK download")

def download(asset_id, token, apk):
    try:
        with request(f"releases/assets/{asset_id}",token,"application/octet-stream") as response:
            copy_limited(response,apk)
    except urllib.error.HTTPError as error:
        with error:
            if error.code not in {301,302,303,307,308}:
                raise
            location=error.headers.get("Location","")
        u=urllib.parse.urlsplit(location)
        if u.scheme!="https" or u.hostname not in ASSET_HOSTS or u.username or u.password or u.port not in (None,443) or u.fragment:
            raise ValueError("Untrusted release asset redirect")
        # No repository token follows redirect to external asset host.
        with urllib.request.build_opener(NoRedirect()).open(location,timeout=60) as response:
            copy_limited(response,apk)

def verify_draft(release_id, tools, output, proposed, env=os.environ):
    token=env.get("GITHUB_TOKEN")
    digest=env.get("IGSEEK_REVIEWED_APK_SHA256","").strip().lower()
    if not token or not HEX.fullmatch(digest):
        raise ValueError("Require repo read and independently reviewed candidate checksum")
    commit,run=identity(env.get("IGSEEK_REVIEWED_SOURCE_COMMIT"),env.get("IGSEEK_REVIEWED_SOURCE_RUN_ID"))
    reviewed_run(commit,run,token)
    asset,url,size=draft_asset(read_json(request(f"releases/{release_id}",token)),release_id,proposed,commit)
    verify_existing_tag(tag(*proposed[:2]),commit,token)
    with tempfile.TemporaryDirectory() as work:
        apk=Path(work)/"draft.apk"
        download(asset,token,apk)
        receipt=inspect(apk,tools,proposed,signed=True)
        if receipt["sha256"]!=digest or receipt["sizeBytes"]!=size:
            raise ValueError("Draft APK does not match reviewed candidate bytes")
    payload={**receipt,"apkUrl":url}
    with output.open("x",encoding="utf-8") as f:
        f.write(json.dumps(payload,ensure_ascii=False,separators=(",",":")))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="action",required=True)
    for action in ("record-build","verify-build"):
        cmd=sub.add_parser(action)
        cmd.add_argument("--tools",type=Path,required=True)
        cmd.add_argument("--directory",type=Path,required=True)
        if action=="record-build":cmd.add_argument("--apk",type=Path,required=True)
    sub.add_parser("preflight")
    sub.add_parser("check-history")
    cmd=sub.add_parser("verify")
    for arg in ("apk","tools","output","unsigned-dir"):
        cmd.add_argument("--"+arg,type=Path,required=True)
    cmd=sub.add_parser("verify-draft")
    cmd.add_argument("--release-id",type=positive_id,required=True)
    cmd.add_argument("--tools",type=Path,required=True)
    cmd.add_argument("--payload",type=Path,required=True)
    args=parser.parse_args()
    try:
        if args.action=="record-build":
            record_build(args.apk,args.tools,args.directory)
        else:
            proposed=expected()
            if args.action=="verify-build":
                verify_build(args.directory,args.tools,proposed)
            elif args.action=="check-history":
                token=os.environ.get("GITHUB_TOKEN")
                if not token:raise ValueError("Authorized repository read required")
                history(proposed[0],code(os.environ["IGSEEK_ANDROID_RELEASE_PREVIOUS_VERSION_CODE"]),token)
            elif args.action=="verify":
                stage(args.apk,args.tools,args.output,proposed,verify_build(args.unsigned_dir,args.tools,proposed))
            elif args.action=="verify-draft":
                verify_draft(args.release_id,args.tools,args.payload,proposed)
        print("Release verification passed.")
        return 0
    except (OSError,ValueError,subprocess.SubprocessError,zipfile.BadZipFile,KeyError):
        # Never print token, redirect URL, APK contents, or signing configuration.
        print("Release verification failed; no approved release artifact produced.",file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
