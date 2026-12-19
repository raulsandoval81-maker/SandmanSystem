from copy import deepcopy
from dataclasses import replace
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

import competition_reader_revision_plan as reader


class ReaderRevisionTests(unittest.TestCase):
    def setUp(self):
        self.create = reader.create
        self.archive = b"reviewed source fixture"
        self.image = f"us-central1-docker.pkg.dev/{reader.PROJECT}/functions/reader@sha256:" + "a" * 64
        self.function = {
            "name": self.create.resource(self.create.READER), "state": "ACTIVE", "environment": "GEN_2",
            "labels": {"sandman-create-run": self.create.READER_RUN, "sandman-source-sha": self.create.p.CANDIDATE},
            "buildConfig": {"entryPoint": self.create.READER, "runtime": reader.RUNTIME, "sourceProvenance": {"resolvedStorageSource": {
                "bucket": f"gcf-v2-sources-{self.create.NUMBER}-us-central1", "object": "source.zip", "generation": "1",
            }}},
            "serviceConfig": {"service": reader.SERVICE, "revision": reader.BASELINE},
        }
        config = {
            "containers": [{"image": self.image, "env": [{"name": "FIXTURE", "value": "test-only-value"}],
                            "ports": [{"containerPort": 8080}], "resources": {"limits": {"memory": "256Mi"}}}],
            "labels": {"team": "staging"}, "timeout": "30s",
        }
        self.baseline_service = {
            "name": reader.SERVICE, "generation": "1", "observedGeneration": "1", "etag": "baseline",
            "latestCreatedRevision": reader.BASELINE_RESOURCE, "latestReadyRevision": reader.BASELINE_RESOURCE,
            "template": {"revision": reader.BASELINE, **deepcopy(config)}, "trafficStatuses": [{"revision": reader.BASELINE, "percent": 100}],
        }
        self.baseline_revision = {"name": reader.BASELINE_RESOURCE, "service": reader.SERVICE, **deepcopy(config)}
        self.hash = patch.object(self.create, "READER_SHA256", sha256(self.archive).hexdigest())
        self.hash.start()
        self.addCleanup(self.hash.stop)

    def prepare(self, existing=None, run_id="1234"):
        return reader.prepare(self.function, self.baseline_service, self.baseline_revision, self.archive,
                              run_id, {reader.BASELINE_RESOURCE} if existing is None else existing)

    def test_exact_request_pins_running_digest_with_runtime_and_no_traffic(self):
        template = self.baseline_service["template"]
        template["containers"][0]["image"] = self.image.split("@")[0] + ":mutable"
        plan = self.prepare()
        body = json.loads(plan.patch_body)
        self.assertEqual(plan.revision, "listmycompetitionevents-repair-1234")
        self.assertEqual(plan.baseline_etag, "baseline")
        self.assertEqual(plan.baseline_traffic, (f"{reader.BASELINE}=100",))
        self.assertEqual(plan.patch_url, f"https://run.googleapis.com/v2/{reader.SERVICE}?updateMask=template,traffic")
        self.assertEqual(body["name"], reader.SERVICE)
        self.assertEqual(body["etag"], "baseline")
        self.assertEqual(body["template"], {
            "revision": plan.revision,
            "containers": self.baseline_revision["containers"],
            "timeout": "30s", "labels": {"team": "staging"},
        })
        self.assertEqual(body["traffic"], [{
            "type": "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION", "revision": reader.BASELINE, "percent": 100,
        }])
        self.assertNotIn("invokerIamDisabled", body)
        self.assertNotIn("test-only-value", repr(plan))
        self.assertTrue(template["containers"][0]["image"].endswith(":mutable"))

    def test_excludes_documented_provider_metadata_from_exact_request(self):
        self.baseline_service["template"]["client"] = "template-client"
        self.baseline_revision.update(client="revision-client", uid="cloud-run-uid", launchStage="GA",
                                      observedGeneration="1", conditions=[{"state": "CONDITION_SUCCEEDED"}])
        self.baseline_revision["containers"][0]["buildInfo"] = {"sourceLocation": "metadata-only"}
        self.baseline_revision["labels"].update({
            "goog-managed-by": "cloudfunctions", "goog-cloudfunctions-runtime": reader.RUNTIME,
        })
        template = json.loads(self.prepare().patch_body)["template"]
        self.assertNotIn("client", template)
        self.assertNotIn("buildInfo", template["containers"][0])
        self.assertEqual(template["labels"], {"team": "staging"})

    def test_different_proposed_digest_blocks_and_tagged_baseline_yields_no_plan(self):
        proposed = json.loads(self.prepare().patch_body)["template"]
        proposed["containers"][0]["image"] = self.image[:-1] + "b"
        with self.assertRaisesRegex(self.create.p.Blocked, r"proposed digest mismatch: containers.image"):
            reader.pre_deploy_fingerprint(proposed, self.baseline_revision, self.image)
        self.baseline_revision["containers"][0]["image"] = self.image.split("@")[0] + ":only-tag"
        with patch.object(reader, "RevisionPlan") as plan, self.assertRaisesRegex(self.create.p.Blocked, "digest unverified"):
            self.prepare()
        plan.assert_not_called()

    def test_unknown_or_unverified_provider_labels_block(self):
        for label in ("goog-unknown-label", "goog-managed-by", "goog-cloudfunctions-runtime"):
            with self.subTest(label=label), patch.dict(self.baseline_revision["labels"], {label: "unverified-value"}), \
                 patch.object(reader, "RevisionPlan") as plan, self.assertRaises(self.create.p.Blocked) as error:
                self.prepare()
            plan.assert_not_called()
            self.assertNotIn("unverified-value", str(error.exception))
            self.assertIn("labels", str(error.exception))

    def test_material_container_mismatch_blocks_before_returning_plan(self):
        self.baseline_service["template"]["containers"][0]["env"][0]["value"] = "changed-test-value"
        with patch.object(reader, "RevisionPlan") as plan, self.assertRaises(self.create.p.Blocked) as error:
            self.prepare()
        plan.assert_not_called()
        self.assertEqual(str(error.exception), "Reader runtime equivalence unproven: containers")

    def test_ambiguous_runtime_differences_block_before_returning_plan(self):
        template = self.baseline_service["template"]
        for delta in (
            {"labels": {"team": "staging", "unknown-label": "unknown-value"}},
            {"containers": [{**template["containers"][0], "providerField": "unknown-value"}]},
            {"healthCheckDisabled": False},
            {"timeout": None},
        ):
            with self.subTest(fields=tuple(delta)), patch.dict(template, delta), \
                 patch.object(reader, "RevisionPlan") as plan, self.assertRaises(self.create.p.Blocked) as error:
                self.prepare()
            plan.assert_not_called()
            self.assertNotIn("unknown-value", str(error.exception))
            self.assertIn("Reader runtime equivalence unproven", str(error.exception))

    def test_automatic_updates_block_the_image_only_plan(self):
        with patch.dict(self.baseline_service, {"buildConfig": {"enableAutomaticUpdates": True}}):
            with self.assertRaisesRegex(self.create.p.Blocked, "containers.sourceCode"):
                self.prepare()

    def test_requires_complete_inventory_and_refuses_revision_collisions(self):
        candidate = f"{reader.SERVICE}/revisions/listmycompetitionevents-repair-1234"
        for inventory in (set(), {reader.BASELINE_RESOURCE, candidate}):
            with self.subTest(inventory=inventory), self.assertRaisesRegex(self.create.p.Blocked, "inventory missing or name already exists"):
                self.prepare(existing=inventory)
        with self.assertRaisesRegex(self.create.p.Blocked, "Invalid rollout run ID"):
            self.prepare(run_id="HEAD")

    def test_wrong_function_candidate_region_source_or_image_stops(self):
        for changes in (
            {"name": self.function["name"].replace("us-central1", "us-east1")},
            {"serviceConfig": {**self.function["serviceConfig"], "service": reader.SERVICE.replace(reader.PROJECT, "other")}},
            {"labels": {**self.function["labels"], "sandman-source-sha": "wrong"}},
        ):
            with self.subTest(changes=changes), patch.dict(self.function, changes), self.assertRaises(self.create.p.Blocked):
                self.prepare()
        source = self.function["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
        with patch.dict(source, {"generation": "0"}), self.assertRaisesRegex(self.create.p.Blocked, "generation-pinned"):
            self.prepare()
        original = self.archive
        self.archive = original + b"wrong"
        with self.assertRaisesRegex(self.create.p.Blocked, "archive does not match"):
            self.prepare()
        self.archive = original
        with patch.dict(self.baseline_revision, {"containers": [{"image": self.image.split("@")[0] + ":latest"}]}):
            with self.assertRaisesRegex(self.create.p.Blocked, "immutable staging digest unverified"):
                self.prepare()

    def test_observed_short_service_name_requires_the_exact_revision_path(self):
        self.baseline_revision["service"] = "listmycompetitionevents"
        self.assertEqual(self.prepare().image, self.image)
        for wrong_path in (
            reader.BASELINE_RESOURCE.replace(reader.PROJECT, "sandman-combat-prod"),
            reader.BASELINE_RESOURCE.replace("us-central1", "us-east1"),
            reader.BASELINE_RESOURCE.replace("/services/listmycompetitionevents/", "/services/other/"),
            reader.BASELINE_RESOURCE.replace(reader.BASELINE, "listmycompetitionevents-00002"),
            reader.BASELINE,
        ):
            with self.subTest(path=wrong_path), patch.dict(self.baseline_revision, {"name": wrong_path}), \
                 self.assertRaisesRegex(self.create.p.Blocked, "revision target"):
                self.prepare()

    def test_rejects_wrong_or_missing_service_on_the_exact_revision(self):
        for service_name in (
            "other", reader.SERVICE.replace(reader.PROJECT, "sandman-combat-prod"),
            "listMyCompetitionEvents", "listmycompetitionevents ", None, "",
        ):
            with self.subTest(service=service_name), patch.dict(self.baseline_revision, {"service": service_name}), \
                 self.assertRaisesRegex(self.create.p.Blocked, "revision target"):
                self.prepare()
        del self.baseline_revision["service"]
        with self.assertRaisesRegex(self.create.p.Blocked, "revision target"):
            self.prepare()

    def test_stops_on_unexpected_provider_response(self):
        plan = self.prepare()
        resource = f"{reader.SERVICE}/revisions/{plan.revision}"
        service = {**self.baseline_service, "latestCreatedRevision": resource, "latestReadyRevision": resource}
        revision = {**self.baseline_revision, "name": resource}
        reader.verify_private_canary(plan, service, revision)
        reader.verify_private_canary(plan, service, {**revision, "service": "listmycompetitionevents"})
        with self.assertRaisesRegex(self.create.p.Blocked, "revision target"):
            reader.verify_private_canary(plan, service, {**revision, "service": "other"})
        for delta in (
            {"reconciling": True}, {"invokerIamDisabled": True}, {"observedGeneration": "0"},
            {"latestReadyRevision": reader.BASELINE_RESOURCE}, {"trafficStatuses": None},
            {"trafficStatuses": [{"revision": plan.revision, "percent": 100}]},
            {"trafficStatuses": [{"revision": reader.BASELINE, "percent": 100, "tag": "unexpected"}]},
        ):
            with self.subTest(delta=delta), self.assertRaises(self.create.p.Blocked):
                reader.verify_private_canary(plan, {**service, **delta}, revision)
        with self.assertRaisesRegex(self.create.p.Blocked, "Unexpected canary revision or image"):
            reader.verify_private_canary(replace(plan, image=self.image[:-1] + "b"), service, revision)
        with self.assertRaisesRegex(self.create.p.Blocked, "runtime changed"):
            reader.verify_private_canary(plan, service, {**revision, "serviceAccount": "different"})

    def test_old_resume_stops_before_transport(self):
        with patch.object(self.create, "snapshot", return_value=(self.function, self.baseline_service)), \
             patch.object(self.create, "verify_source_archive", return_value={"generation": "1"}), \
             patch.object(self.create, "record"), patch.object(self.create, "enable_transport") as write:
            with self.assertRaisesRegex(self.create.p.Blocked, "Reader transport still private"):
                self.create.resume_reader("fixture-token", {}, (), {})
            write.assert_not_called()
