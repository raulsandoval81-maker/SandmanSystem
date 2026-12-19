from copy import deepcopy
from dataclasses import replace
from hashlib import sha256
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
            "buildConfig": {"entryPoint": self.create.READER, "sourceProvenance": {"resolvedStorageSource": {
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
        self.baseline_revision = {"name": reader.BASELINE_RESOURCE, **deepcopy(config)}
        self.hash = patch.object(self.create, "READER_SHA256", sha256(self.archive).hexdigest())
        self.hash.start()
        self.addCleanup(self.hash.stop)

    def prepare(self, existing=None, run_id="1234"):
        return reader.prepare(self.function, self.baseline_service, self.baseline_revision, self.archive,
                              run_id, {reader.BASELINE_RESOURCE} if existing is None else existing)

    def test_private_candidate_has_fresh_name_exact_digest_and_no_traffic(self):
        plan = self.prepare()
        self.assertEqual(plan.revision, "listmycompetitionevents-repair-1234")
        self.assertEqual(plan.baseline_etag, "baseline")
        self.assertEqual(plan.baseline_traffic, (f"{reader.BASELINE}=100",))
        self.assertIn(f"--image={self.image}", plan.private_deploy_args())
        self.assertIn("--revision-suffix=repair-1234", plan.private_deploy_args())
        self.assertIn("--no-traffic", plan.private_deploy_args())
        self.assertFalse(any("invoker" in a or "unauthenticated" in a for a in plan.private_deploy_args()))

    def test_allows_documented_provider_metadata_differences(self):
        self.baseline_service["template"]["client"] = "template-client"
        self.baseline_revision.update(client="revision-client", uid="cloud-run-uid", launchStage="GA",
                                      observedGeneration="1", conditions=[{"state": "CONDITION_SUCCEEDED"}])
        self.baseline_revision["containers"][0]["buildInfo"] = {"sourceLocation": "metadata-only"}
        self.assertIn("--no-traffic", self.prepare().private_deploy_args())

    def test_material_container_mismatch_blocks_before_returning_plan(self):
        self.baseline_service["template"]["containers"][0]["env"][0]["value"] = "changed-test-value"
        with patch.object(reader, "RevisionPlan") as plan, self.assertRaises(self.create.p.Blocked) as error:
            self.prepare()
        plan.assert_not_called()
        self.assertEqual(str(error.exception), "Reader runtime equivalence unproven: container configuration differs")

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
            with self.assertRaisesRegex(self.create.p.Blocked, "image-only deployment"):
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
            with self.assertRaisesRegex(self.create.p.Blocked, "immutable staging image"):
                self.prepare()

    def test_stops_on_unexpected_provider_response(self):
        plan = self.prepare()
        resource = f"{reader.SERVICE}/revisions/{plan.revision}"
        service = {**self.baseline_service, "latestCreatedRevision": resource, "latestReadyRevision": resource}
        revision = {**self.baseline_revision, "name": resource}
        reader.verify_private_canary(plan, service, revision)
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
