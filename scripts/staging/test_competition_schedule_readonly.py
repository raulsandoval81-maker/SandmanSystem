import base64
import importlib
import io
import json
import unittest
from unittest.mock import patch

preflight = importlib.import_module("competition-schedule-readonly")


class CompetitionSchedulePreflightTests(unittest.TestCase):
    def setUp(self):
        self.env = {
            "GITHUB_REPOSITORY": preflight.REPO,
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_WORKFLOW_REF": f"{preflight.REPO}/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "CONFIRM_PROJECT": preflight.PROJECT,
            "CANDIDATE": preflight.CANDIDATE,
            "APPROVAL": preflight.APPROVAL,
            "STAGING_TOKEN": "mock-token",
            "P0_STAGING_PASSWORD": "mock-password-do-not-print",
            "P0_STAGING_FIXTURES": json.dumps({
                "ownAthlete": "staging-athlete",
                "roles": {
                    "management": {"uid": "staging-manager", "email": "manager@example.invalid"},
                    "parent": {"uid": "staging-guardian", "email": "guardian@example.invalid"},
                },
            }),
        }

    def config(self):
        return {"projectId": preflight.PROJECT, "authDomain": preflight.PROJECT + ".firebaseapp.com",
                "apiKey": "mock-api-key", "syntheticDataOnly": True}

    def test_wrong_project_stops_before_network(self):
        self.env["CONFIRM_PROJECT"] = "sandmandashboard"
        with patch.object(preflight, "request") as network:
            with self.assertRaisesRegex(preflight.Blocked, "CONFIRM_PROJECT"):
                preflight.preflight(self.env)
            network.assert_not_called()

    def test_wrong_live_project_stops_before_hosting_reads(self):
        with patch.object(preflight, "read_json", side_effect=[
            {**self.config(), "projectId": "sandmandashboard"}, self.config()
        ]), patch.object(preflight, "active_hosting") as hosting:
            with self.assertRaisesRegex(preflight.Blocked, "project or staging marker mismatch"):
                preflight.preflight(self.env)
            hosting.assert_not_called()

    def test_baseline_drift_stops(self):
        with patch.object(preflight, "request", return_value=io.BytesIO(b"changed")):
            with self.assertRaisesRegex(preflight.Blocked, "Served asset drift: /management/competition/"):
                preflight.verify_assets(preflight.SITE + "/versions/base")

    def test_missing_rollback_source_stops_before_archive_access(self):
        name = preflight.SAVE
        service = preflight.PARENT + "/services/upsertcompetitionevent"
        revision = service + "/revisions/upsertcompetitionevent-00001"
        row = {
            "name": f"{preflight.PARENT}/functions/{name}", "environment": "GEN_2", "state": "ACTIVE",
            "buildConfig": {"entryPoint": name, "build": preflight.PARENT + "/builds/mock-id"},
            "serviceConfig": {"revision": revision.rsplit("/", 1)[-1], "service": service},
        }
        with patch.object(preflight, "read_json", side_effect=[
            {"latestReadyRevision": revision, "trafficStatuses": [{"revision": revision, "percent": 100}]},
            {"name": revision}, {"id": "mock-id", "status": "SUCCESS"},
        ]), patch.object(preflight, "verify_archive") as archive:
            with self.assertRaisesRegex(preflight.Blocked, "Missing rollback source reference"):
                preflight.function_evidence("mock-token", name, row)
            archive.assert_not_called()

    def test_traffic_uses_the_exact_ready_revision_and_full_allocation(self):
        name = preflight.SAVE
        service = preflight.PARENT + "/services/upsertcompetitionevent"
        short = "upsertcompetitionevent-00002-taj"
        revision = service + "/revisions/" + short
        row = {
            "name": f"{preflight.PARENT}/functions/{name}", "environment": "GEN_2", "state": "ACTIVE",
            "buildConfig": {"entryPoint": name, "build": preflight.PARENT + "/builds/mock-id"},
            "serviceConfig": {"revision": short, "service": service},
        }
        for target_revision, percent, ready, exact, accepted in (
            (short, 100, revision, revision, True),
            (revision, 100, revision, revision, True),
            (short, 99, revision, revision, False),
            ("a-different-revision", 100, revision, revision, False),
            (preflight.PARENT + "/services/unrelated/revisions/" + short, 100, revision, revision, False),
            (short, 100, "a-different-ready-revision", revision, False),
            (short, 100, revision, "a-different-exact-revision", False),
        ):
            with self.subTest(target_revision=target_revision, percent=percent, ready=ready, exact=exact):
                with patch.object(preflight, "read_json", side_effect=[
                    {"latestReadyRevision": ready, "trafficStatuses": [{"revision": target_revision, "percent": percent}]},
                    {"name": exact}, {"id": "mock-id", "status": "SUCCESS"},
                ]) as read, patch.object(preflight, "verify_archive") as archive:
                    expected = "Missing rollback source reference" if accepted else "Function traffic does not match"
                    with self.assertRaisesRegex(preflight.Blocked, expected):
                        preflight.function_evidence("mock-token", name, row)
                    self.assertEqual(read.call_count, 3 if accepted else 2)
                    archive.assert_not_called()

    def test_missing_fixtures_stop_before_cloud_inventory(self):
        self.env["P0_STAGING_FIXTURES"] = "{}"
        with patch.object(preflight, "read_json", return_value=self.config()), patch.object(preflight, "active_hosting") as hosting:
            with self.assertRaisesRegex(preflight.Blocked, "Missing approved synthetic management fixture"):
                preflight.preflight(self.env)
            hosting.assert_not_called()

    def test_signed_in_roles_require_boolean_synthetic_claim(self):
        fixtures, _, password = preflight.fixture_inputs(self.env)
        for role in ("management", "parent"):
            uid = fixtures[role]["uid"]
            for marker in ({}, {"synthetic": False}, {"synthetic": "true"}, {"synthetic": True}):
                with self.subTest(role=role, marker=marker):
                    claims = {"sub": uid, "aud": preflight.PROJECT,
                              "iss": "https://securetoken.google.com/" + preflight.PROJECT, **marker}
                    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
                    token = f"mock.{payload}.mock"
                    with patch.object(preflight, "read_json", return_value={"localId": uid, "idToken": token}):
                        if marker.get("synthetic") is True:
                            self.assertEqual(preflight.sign_in("key", fixtures[role], password, role), token)
                        else:
                            with self.assertRaisesRegex(preflight.Blocked, "Firebase Auth synthetic claim"):
                                preflight.sign_in("key", fixtures[role], password, role)

    def link_row(self, **extra):
        fields = {"parentUid": "staging-guardian", "athleteUid": "STAGING-ATHLETE", "status": "active", **extra}
        return {"document": {"name": "parentAthleteLinks/an-independent-document-id",
                             "fields": {key: {"stringValue": value} for key, value in fields.items()}}}

    def test_missing_inactive_and_revoked_links_stop(self):
        artifact = self.link_row(status="inactive", deactivationReason="missing_athlete_repair_artifact")
        active = self.link_row()
        for rows, reason in (
            ([{"readTime": "mock-time"}], "Missing active"),
            ([artifact], "Missing active"),
            ([active, self.link_row(status="inactive")], "Missing active"),
            ([active, self.link_row(status="inactive", revokedAt="mock-date")], "revoked"),
            ([active, self.link_row(status="inactive", deactivationReason="missing_athlete_repair_artifact",
                                   revokedAt="mock-date")], "revoked"),
        ):
            with self.subTest(reason=reason, rows=rows), patch.object(preflight, "read_json", return_value=rows):
                with self.assertRaisesRegex(preflight.Blocked, reason):
                    preflight.verify_guardian_link("staging-token", "staging-guardian", "STAGING-ATHLETE")

    def test_athlete_requires_boolean_synthetic_marker(self):
        for marker in ({}, {"synthetic": False}, {"synthetic": "true"}):
            with self.subTest(marker=marker), patch.object(
                preflight, "sign_in", side_effect=["manager-id-token", "guardian-id-token"]
            ), patch.object(preflight, "verify_guardian_link"), patch.object(preflight, "document", side_effect=[
                {"role": "management", "status": "active", "locationIds": [preflight.ACADEMY]},
                {"locationId": preflight.ACADEMY, "disciplines": ["wrestling"], **marker},
            ]), patch.object(preflight, "read_json") as family:
                with self.assertRaisesRegex(preflight.Blocked, "athlete synthetic marker"):
                    preflight.verify_fixtures("staging-token", self.config(), preflight.fixture_inputs(self.env))
                family.assert_not_called()

    def test_positive_fixture_queries_noncanonical_document_id_and_uses_guardian_token(self):
        artifact = self.link_row(status="inactive", deactivationReason="missing_athlete_repair_artifact")
        with patch.object(preflight, "sign_in", side_effect=["manager-id-token", "guardian-id-token"]) as login, patch.object(
            preflight, "document", side_effect=[
                {"role": "location_manager", "status": "active", "locations": [preflight.ACADEMY]},
                {"locationId": preflight.ACADEMY, "disciplines": {"wrestling": {}}, "authUid": "athlete-auth",
                 "synthetic": True},
            ],
        ) as documents, patch.object(preflight, "read_json", side_effect=[
            [self.link_row(), artifact], {"result": {"ok": True, "athleteId": "STAGING-ATHLETE", "events": []}},
        ]) as reads:
            result = preflight.verify_fixtures("staging-token", self.config(), preflight.fixture_inputs(self.env))
            self.assertTrue(result["signedIn"])
            self.assertEqual(login.call_count, 2)
            documents.assert_any_call("Protected identity synthetic athlete read", "athletes/STAGING-ATHLETE", "staging-token")
            self.assertEqual(documents.call_args_list[0].args[2], "manager-id-token")
            _, query_url, query_token, payload = reads.call_args_list[0].args
            self.assertEqual(query_url, preflight.DOCUMENTS.rstrip("/") + ":runQuery")
            self.assertEqual(query_token, "staging-token")
            query = payload["structuredQuery"]
            self.assertEqual(query["from"], [{"collectionId": "parentAthleteLinks"}])
            filters = query["where"]["compositeFilter"]
            self.assertEqual(filters["op"], "AND")
            self.assertEqual([f["fieldFilter"] for f in filters["filters"]], [
                {"field": {"fieldPath": "parentUid"}, "op": "EQUAL", "value": {"stringValue": "staging-guardian"}},
                {"field": {"fieldPath": "athleteUid"}, "op": "EQUAL", "value": {"stringValue": "STAGING-ATHLETE"}},
            ])
            self.assertEqual(reads.call_args.args, (
                "Signed-in guardian competition read",
                f"https://us-central1-{preflight.PROJECT}.cloudfunctions.net/listMyCompetitionEvents",
                "guardian-id-token", {"data": {"athleteId": "STAGING-ATHLETE"}},
            ))
            self.assertNotIn("password", json.dumps(result))
            self.assertNotIn("token", json.dumps(result))
            self.assertNotIn("an-independent-document-id", json.dumps(result))

    def test_existing_publish_callable_in_a_later_page_blocks(self):
        name = f"projects/{preflight.PROJECT}/locations/us-east1/functions/{preflight.PUBLISH}"
        with patch.object(preflight, "read_json", side_effect=[
            {"nextPageToken": "second"}, {"functions": [{"name": name}]}
        ]) as reads:
            with self.assertRaisesRegex(preflight.Blocked, "Publish Function already exists"):
                preflight.verify_publish_absent("mock-token")
            self.assertTrue(reads.call_args.args[1].endswith("?pageToken=second"))

    def test_incomplete_inventory_or_service_conflict_blocks(self):
        for pages, message in (
            ([{"unreachable": ["us-east1"]}], "unreachable"),
            ([{}, {}, {"services": [{"name": preflight.PUBLISH_SERVICE}]}], "Conflicting Cloud Run"),
        ):
            with patch.object(preflight, "read_json", side_effect=pages):
                with self.assertRaisesRegex(preflight.Blocked, message):
                    preflight.verify_publish_absent("mock-token")

    def test_plan_is_create_first_with_exact_scope_and_auth_gate(self):
        create, update, hosting = preflight.future_release_plan()
        self.assertEqual([(row["operation"], row["resource"]) for row in (create, update, hosting)], [
            ("create", preflight.PUBLISH_RESOURCE), ("update", f"{preflight.PARENT}/functions/upsertCompetitionEvent"),
            ("overlay", "sites/sandman-combat-staging"),
        ])
        self.assertIn("callable-auth-verified", create["gateAfter"])
        self.assertEqual(create["rollback"], "delete-only-if-resource-and-revision-match-run-receipt")
        self.assertEqual(hosting["paths"], [
            "/assets/js/competition-events.js", "/coaches/competition-schedule/competition-schedule.css",
            "/coaches/competition-schedule/competition-schedule.js", "/coaches/competition-schedule/index.html",
            "/management/competition/index.html",
        ])

    def test_changed_hosting_release_stops_without_evidence(self):
        version = preflight.SITE + "/versions/base"
        with patch.object(preflight, "read_json", side_effect=[
            self.config(), self.config(), {"name": version, "status": "FINALIZED", "config": {}}
        ]), patch.object(preflight, "active_hosting", side_effect=[("first", version), ("second", version)]), patch.object(
            preflight, "verify_assets", return_value=preflight.BASELINE
        ), patch.object(preflight, "hosting_inventory", return_value="manifest-digest"), patch.object(
            preflight, "verify_publish_absent"
        ), patch.object(preflight, "read_function", return_value={}), patch.object(
            preflight, "function_evidence", return_value={}
        ), patch.object(preflight, "verify_fixtures", return_value={}):
            with self.assertRaisesRegex(preflight.Blocked, "Hosting release changed"):
                preflight.preflight(self.env)


if __name__ == "__main__":
    unittest.main()
