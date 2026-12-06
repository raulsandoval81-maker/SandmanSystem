from copy import deepcopy
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

import hosting_resume as x

def revision(rev, image):
    return {"name":f"{x.SERVICE}/revisions/{rev}", "serviceAccount":x.RUNTIME, "timeout":"60s",
            "containers":[{"image":image,"env":[{"name":"APP_ENV","value":"staging"}]}]}

class HostingResume(TestCase):
    def test_only_reviewed_hosting_guard(self):
        sha = "e"*40
        env = {"GITHUB_REPOSITORY": x.p.REPO, "GITHUB_REF": "refs/heads/main",
               "GITHUB_WORKFLOW_REF": x.p.WORKFLOW, "GITHUB_EVENT_NAME": "workflow_dispatch",
               "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": x.p.PROJECT, "AVATAR_MODE": "deploy",
               "ATHLETE_OS_ACTION": x.ACTION, "ATHLETE_OS_RELEASE_ID": "athlete-os-cleanup-1039",
               "ATHLETE_OS_RELEASE_APPROVAL": x.APPROVAL, "GITHUB_SHA": sha, "ATHLETE_OS_SOURCE":sha}
        x.guard(env, sha)
        for drift in ({"CONFIRM_PROJECT":"sandmandashboard"}, {"GITHUB_RUN_ATTEMPT":"2"},
                      {"ATHLETE_OS_RELEASE_APPROVAL": x.r.APPROVAL}, {"ATHLETE_OS_ACTION":"athlete-os-cleanup-publish"}):
            with self.subTest(drift=drift), self.assertRaises(ValueError):
                x.guard(env | drift, sha)

    def test_runtime_comparison_ignores_only_container_image(self):
        old=revision(x.PREVIOUS,"old")
        new=revision(x.REVISION,"new")
        self.assertEqual(x.normalize_revision(old,x.PREVIOUS),x.normalize_revision(new,x.REVISION))
        changed=deepcopy(new); changed["containers"][0]["env"][0]["value"]="different"
        self.assertNotEqual(x.normalize_revision(old,x.PREVIOUS),x.normalize_revision(changed,x.REVISION))

    def test_runtime_gate_excludes_only_verified_build_source_location(self):
        old=revision(x.PREVIOUS,"old")
        new=revision(x.REVISION,"new")
        old["containers"][0]["buildInfo"]={"functionTarget":"challengeBlockCall", "sourceLocation":"prior"}
        new["containers"][0]["buildInfo"]={"functionTarget":"challengeBlockCall", "sourceLocation":"uploaded"}
        normalize=lambda row, rev: x.normalize_revision(row,rev,compare_runtime_only=True)
        self.assertNotEqual(x.normalize_revision(old,x.PREVIOUS),x.normalize_revision(new,x.REVISION))
        self.assertEqual(normalize(old,x.PREVIOUS),normalize(new,x.REVISION))
        self.assertEqual(new["containers"][0]["buildInfo"]["sourceLocation"],"uploaded")
        for name,value in (("functionTarget","wrong"),("sourceLocation",None)):
            changed=deepcopy(new)
            changed["containers"][0]["buildInfo"][name]=value
            self.assertNotEqual(normalize(old,x.PREVIOUS),normalize(changed,x.REVISION))

    def test_runtime_identity_required(self):
        row=revision(x.REVISION,"new")
        with self.assertRaises(ValueError):
            x.normalize_revision(row | {"serviceAccount":""},x.REVISION)

    def test_wrong_generation_is_stopped_before_any_cloud_reads(self):
        with patch("hosting_resume.h.read") as read:
            with self.assertRaisesRegex(ValueError,"archive drifted"):
                x.verify_function("scoped",{"revision":x.REVISION,"source":{"generation":"1"}},{"revision":x.PREVIOUS})
            read.assert_not_called()

    def test_hosting_drift_stops_before_any_mutation_or_runtime_call(self):
        with patch("hosting_resume.p.inspect", return_value={"hosting":{"generation":"different"}}), \
                patch("hosting_resume.verify_function") as verify, patch("hosting_resume.h.api") as api:
            with self.assertRaisesRegex(ValueError,"Hosting differs"):
                x.publish("scoped",Path.cwd(),{},{"hosting":{}})
            verify.assert_not_called()
            api.assert_not_called()

    def test_runtime_drift_blocks_all_hosting_writes(self):
        before={"hosting":{},"callable":{}}
        with patch("hosting_resume.p.inspect", return_value=before), \
                patch("hosting_resume.verify_function",side_effect=ValueError("Runtime settings differ")), \
                patch("hosting_resume.h.api") as api:
            with self.assertRaisesRegex(ValueError,"Runtime settings differ"):
                x.publish("scoped",Path.cwd(),{},before)
            api.assert_not_called()
