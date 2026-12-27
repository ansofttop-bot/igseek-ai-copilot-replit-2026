"""Offline gate tests using synthetic Android tool/HTTP output, no keys."""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import zipfile
import release_candidate as r

PIN="a5"*32
COMMIT="e9"*20
RUN=987
ENV={"IGSEEK_EXPECTED_VERSION_CODE":"7","IGSEEK_EXPECTED_VERSION_NAME":"2.2.2",
     "IGSEEK_ANDROID_RELEASE_PREVIOUS_VERSION_CODE":"6","IGSEEK_ANDROID_RELEASE_SIGNER_SHA256":PIN,
     "GITHUB_SHA":COMMIT,"GITHUB_RUN_ID":str(RUN)}
EXPECTED=(7,"2.2.2",PIN)
APK=b"synthetic signed APK placeholder (not an actual signature)"
HASH=hashlib.sha256(APK).hexdigest()
BADGING="package: name='com.igseek.mobile' versionCode='7' versionName='2.2.2'\nsdkVersion:'24'\n"
SIGNATURE=("Verifies\nVerified using v2 scheme (APK Signature Scheme v2): true\nNumber of signers: 1\n"
           f"Signer #1 certificate DN: CN=Fixture Only\nSigner #1 certificate SHA-256 digest: {PIN}\nSigner #1 key algorithm: RSA\n")
TAG=r.tag(*EXPECTED[:2]); FILENAME=r.artifact_name(*EXPECTED[:2]); URL=f"{r.RELEASE_URL}/{TAG}/{FILENAME}"
HERE=Path(__file__).parent
def report(tool,*args):
    return {"aapt":BADGING,"apksigner":SIGNATURE,"zipalign":""}[tool.name]
def response(obj):
    return io.BytesIO(json.dumps(obj).encode())
def draft():
    return {"id":123,"tag_name":TAG,"draft":True,"prerelease":False,"target_commitish":COMMIT,
            "assets":[{"id":456,"name":FILENAME,"browser_download_url":URL,"size":len(APK),"state":"uploaded"}]}
def unsigned_file(path):
    with zipfile.ZipFile(path,"w") as archive:archive.writestr("AndroidManifest.xml",b"fixture")

class GateTests(unittest.TestCase):
    def test_preflight(self):
        self.assertEqual(r.expected(ENV),EXPECTED)
        for k,v in (("IGSEEK_EXPECTED_VERSION_CODE","6"),("IGSEEK_EXPECTED_VERSION_CODE","2100000001"),
                    ("IGSEEK_EXPECTED_VERSION_NAME","../fixture"),("IGSEEK_ANDROID_RELEASE_PREVIOUS_VERSION_CODE","7"),
                    ("IGSEEK_ANDROID_RELEASE_PREVIOUS_VERSION_CODE","1"),("IGSEEK_ANDROID_RELEASE_SIGNER_SHA256","")):
            with self.assertRaises(ValueError):r.expected({**ENV,k:v})

    def test_badging_and_signer(self):
        self.assertEqual(r.badging(BADGING),("com.igseek.mobile",7,"2.2.2",24))
        self.assertEqual(r.signer(SIGNATURE),PIN)
        for bad in (BADGING+BADGING,BADGING+"application-debuggable\n",BADGING.replace("sdkVersion:'24'","sdkVersion:'21'")):
            with self.assertRaises(ValueError):r.badging(bad)
        for bad in (SIGNATURE.replace("Verifies","invalid"),SIGNATURE.replace(": true",": false"),
                    SIGNATURE.replace("signers: 1","signers: 2"),SIGNATURE.replace("Fixture Only","Android Debug"),
                    SIGNATURE.replace("RSA","EC"),SIGNATURE.replace(PIN,"invalid")):
            with self.assertRaises(ValueError):r.signer(bad)

    def test_unsigned_gate(self):
        with tempfile.TemporaryDirectory() as work:
            apk=Path(work)/"unsigned.apk";unsigned_file(apk);r.unsigned(apk)
            with zipfile.ZipFile(apk,"a") as z:z.writestr("META-INF/fixture.RSA",b"not a key")
            with self.assertRaises(ValueError):r.unsigned(apk)

    def test_record_and_bind_build(self):
        with tempfile.TemporaryDirectory() as work,patch.object(r,"command",report):
            root=Path(work);apk=root/"build.apk";unsigned_file(apk)
            env={**ENV,"GITHUB_OUTPUT":str(root/"outputs")};directory=root/"candidate"
            r.record_build(apk,root,directory,env)
            outputs=dict(line.split("=",1) for line in (root/"outputs").read_text().splitlines())
            trusted={**env,"IGSEEK_UNSIGNED_APK_SHA256":outputs["apk_sha256"],"IGSEEK_UNSIGNED_RECEIPT_SHA256":outputs["receipt_sha256"]}
            receipt=r.verify_build(directory,root,EXPECTED,trusted)
            self.assertEqual(receipt["sourceCommit"],COMMIT);self.assertEqual(receipt["sourceRunId"],RUN)
            for k,v in (("GITHUB_SHA","ff"*20),("GITHUB_RUN_ID","333"),("IGSEEK_UNSIGNED_APK_SHA256","00"*32),
                        ("IGSEEK_UNSIGNED_RECEIPT_SHA256","00"*32)):
                with self.assertRaises(ValueError):r.verify_build(directory,root,EXPECTED,{**trusted,k:v})
            with zipfile.ZipFile(directory/"unsigned.apk","a") as z:z.writestr("changed",b"tamper")
            with self.assertRaises(ValueError):r.verify_build(directory,root,EXPECTED,trusted)

    def test_signed_receipt_and_negative_gates(self):
        with tempfile.TemporaryDirectory() as work:
            root=Path(work);apk=root/"signed.apk";apk.write_bytes(APK);out=root/"out"
            provenance={"sha256":"bb"*32,"sourceCommit":COMMIT,"sourceRunId":RUN}
            for badging, signature in ((BADGING.replace("com.igseek.mobile","com.igseek.app"),SIGNATURE),
                                       (BADGING+"application-debuggable\n",SIGNATURE),
                                       (BADGING.replace("versionCode='7'","versionCode='6'"),SIGNATURE),
                                       (BADGING,SIGNATURE.replace(PIN,"bb"*32))):
                with patch.object(r,"command",side_effect=lambda tool,*args:{"aapt":badging,"apksigner":signature,"zipalign":""}[tool.name]):
                    with self.assertRaises(ValueError):r.stage(apk,root,out,EXPECTED,provenance)
                    self.assertFalse(out.exists())
            with patch.object(r,"command",report):r.stage(apk,root,out,EXPECTED,provenance)
            receipt=json.loads((out/"candidate.json").read_text())
            self.assertEqual(receipt["sha256"],HASH);self.assertEqual(receipt["minSdk"],24)
            self.assertEqual(receipt["sourceCommit"],COMMIT)
            self.assertTrue(receipt["candidateOnly"]);self.assertNotIn("apkUrl",receipt)
            self.assertEqual((out/FILENAME).read_bytes(),APK)

    def test_tool_failure(self):
        with tempfile.TemporaryDirectory() as work:
            apk=Path(work)/"signed.apk";apk.write_bytes(APK)
            with patch.object(r,"command",side_effect=subprocess.CalledProcessError(1,["fixture"])):
                with self.assertRaises(subprocess.CalledProcessError):r.inspect(apk,apk.parent,EXPECTED,signed=True)

    def test_history(self):
        native={"draft":False,"prerelease":False,"tag_name":TAG}
        web={"draft":False,"prerelease":False,"tag_name":"web-release"}
        def check(c,p,latest):
            with patch.object(r,"request",side_effect=lambda path,*a:response(latest if path=="releases/latest" else [native,web])):
                r.history(c,p,"fixture")
        check(8,7,native)
        for c,p,latest in ((8,6,native),(7,7,native),(8,7,web)):
            with self.assertRaises(ValueError):check(c,p,latest)
        with patch.object(r,"request",return_value=response([web])):r.history(7,6,"fixture")

    def test_draft_binding(self):
        self.assertEqual(r.draft_asset(draft(),123,EXPECTED,COMMIT),(456,URL,len(APK)))
        for key,value in (("draft",False),("prerelease",True),("target_commitish","main"),("tag_name","web"),("id",124)):
            with self.assertRaises(ValueError):r.draft_asset({**draft(),key:value},123,EXPECTED,COMMIT)
        for asset in ({"name":"other.APK"},{"name":"android-update.json"},{"name":"extra.zip"},
                      {"name":"notes.txt"},{"name":FILENAME},{"name":"payload.bin"}):
            with self.subTest(extra_asset=asset):
                d=draft();d["assets"].append(asset)
                with self.assertRaises(ValueError):r.draft_asset(d,123,EXPECTED,COMMIT)
        d=draft();d["assets"]=[]
        with self.assertRaises(ValueError):r.draft_asset(d,123,EXPECTED,COMMIT)
        d=draft();d["assets"][0]["browser_download_url"]="https://example.invalid"
        with self.assertRaises(ValueError):r.draft_asset(d,123,EXPECTED,COMMIT)

    def test_reviewed_run_and_existing_tag(self):
        run={"id":RUN,"head_sha":COMMIT,"head_branch":"main","event":"workflow_dispatch","status":"completed",
             "conclusion":"success","path":".github/workflows/igseek-android-release.yml","head_repository":{"full_name":r.REPO}}
        for k,v in ((None,None),("head_sha","bb"*20),("conclusion","failure"),("head_branch","feature")):
            with patch.object(r,"request",return_value=response(run if k is None else {**run,k:v})):
                if k is None:r.reviewed_run(COMMIT,RUN,"fixture")
                else:
                    with self.assertRaises(ValueError):r.reviewed_run(COMMIT,RUN,"fixture")
        for digest in (COMMIT,"bb"*20):
            with patch.object(r,"request",return_value=response({"ref":"refs/tags/"+TAG,"object":{"type":"commit","sha":digest}})):
                if digest==COMMIT:r.verify_existing_tag(TAG,COMMIT,"fixture")
                else:
                    with self.assertRaises(ValueError):r.verify_existing_tag(TAG,COMMIT,"fixture")

    def test_draft_byte_verification(self):
        for checksum in (HASH,"00"*32):
            with tempfile.TemporaryDirectory() as d,patch.object(r,"command",report),patch.object(r,"reviewed_run"),patch.object(r,"verify_existing_tag"),patch.object(r,"request",return_value=response(draft())),patch.object(r,"download",side_effect=lambda asset,token,apk:apk.write_bytes(APK)):
                out=Path(d)/"payload.json"
                env={"GITHUB_TOKEN":"fixture","IGSEEK_REVIEWED_APK_SHA256":checksum,
                     "IGSEEK_REVIEWED_SOURCE_COMMIT":COMMIT,"IGSEEK_REVIEWED_SOURCE_RUN_ID":str(RUN)}
                if checksum!=HASH:
                    with self.assertRaises(ValueError):r.verify_draft(123,Path(d),out,EXPECTED,env)
                    self.assertFalse(out.exists())
                else:
                    r.verify_draft(123,Path(d),out,EXPECTED,env)
                    obj=json.loads(out.read_text());self.assertEqual(obj["apkUrl"],URL)
                    self.assertEqual(set(obj),{"schemaVersion","packageName","versionCode","versionName","minSdk","sizeBytes","sha256","signerSha256","apkUrl"})

    def test_no_token_to_redirect(self):
        for host in ("https://release-assets.githubusercontent.com/fixture","https://evil.invalid/fixture","http://release-assets.githubusercontent.com/fixture"):
            error=HTTPError("https://api.github.com/fixture",302,"redirect",{"Location":host},io.BytesIO())
            with tempfile.TemporaryDirectory() as d,patch.object(r,"request",side_effect=error),patch.object(r.urllib.request,"build_opener") as build:
                apk=Path(d)/"asset.apk"
                if host.startswith("https://release-assets.githubusercontent.com/"):
                    build.return_value.open.return_value=io.BytesIO(APK)
                    r.download(456,"fixture-not-token",apk);build.return_value.open.assert_called_once_with(host,timeout=60)
                else:
                    with self.assertRaises(ValueError):r.download(456,"fixture-not-token",apk)
                    build.assert_not_called();self.assertFalse(apk.exists())

    def test_missing_secrets_fail_closed(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);file=root/"fixture";file.write_bytes(APK)
            for script,args in (("sign-release-candidate.sh",[root,root,root/"out",file]),
                                ("sign-release-manifest.sh",[file,root/"manifest"])):
                proc=subprocess.run(["bash",str(HERE/script),*map(str,args)],env={"PATH":os.environ["PATH"],**ENV},capture_output=True)
                self.assertNotEqual(proc.returncode,0);self.assertIn(b"Missing authorized signing configuration",proc.stderr)
                self.assertFalse((root/"out").exists());self.assertFalse((root/"manifest").exists())

    def test_workflow_scopes(self):
        root=HERE.parents[1]
        import re
        for workflow in ("igseek-android-release.yml","igseek-android-manifest.yml"):
            s=(root/".github/workflows"/workflow).read_text()
            self.assertIn("on:\n  workflow_dispatch:",s);self.assertNotRegex(s,r"(?m)^  (push|schedule|pull_request|workflow_call):")
            self.assertNotIn("contents: write",s);self.assertIn("environment: android-release",s)
            self.assertNotRegex(s,r"(?m)\b(gh release|git push|curl -X POST)\b")
            self.assertTrue(all(re.fullmatch(r"[a-f0-9]{40}",ref) for ref in re.findall(r"uses: [^@\s]+@([^\s]+)",s)))
            if workflow.endswith("release.yml"):
                build,sign=s.split("  signed-candidate:",1)
                self.assertNotIn("secrets.",build);self.assertNotIn("environment: android-release",build)
                self.assertNotIn("gradle/actions",sign);self.assertNotIn("run: gradle",sign)
                self.assertIn("needs: unsigned-build",sign);self.assertIn("artifact-ids:",sign)
                self.assertLess(sign.index("verify-build"),sign.index("secrets."));self.assertLess(sign.index("zipalign"),sign.index("secrets."))

    def test_java_source_fails_without_secrets(self):
        if not shutil.which("java"):self.skipTest("Local JDK unavailable")
        proc=subprocess.run(["java",str(HERE/"ManifestSigner.java")],env={"PATH":os.environ["PATH"]},capture_output=True,timeout=30)
        self.assertNotEqual(proc.returncode,0);self.assertIn(b"Manifest signing or verification failed.",proc.stderr)

if __name__=="__main__":unittest.main()
