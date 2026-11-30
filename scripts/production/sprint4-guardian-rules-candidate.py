"""Construct production Rules from immutable production and staging evidence; no cloud writes."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def replace_once(text, old, new):
    require(text.count(old) == 1, "Rules anchor missing or ambiguous")
    return text.replace(old, new, 1)

def section(text, start, end):
    require(text.count(start) == 1, "Rules section start missing or ambiguous")
    i = text.index(start)
    j = text.index(end, i + len(start))
    return text[i:j]

def candidate(live, reviewed):
    # Preserve all production bytes except the reviewed guardian and lane policy areas.
    old_athlete = section(live, "    match /athletes/{athleteId} {", "      allow list:")
    new_athlete = replace_once(old_athlete, "        || isLinkedParent(athleteId)\n",
        '        || guardianAccess(athleteId, resource.data.get("parentUid", ""))\n')
    require('guardianAccess(athleteId, resource.data.get("parentUid", ""))' in
            section(reviewed, "    match /athletes/{athleteId} {", "      allow list:"),
            "Staged guardian athlete rule differs")
    start = "    match /laneSubmissions/{athleteId} {"
    end = "    /* --------------------------------------\n       Parents\n"
    old_lanes = section(live, start, end)
    new_lanes = section(reviewed, start, end)
    require("guardianAccess(athleteId," in new_lanes and
            "function canCreateLaneHistory(" in new_lanes and
            "isCoachAssignedToAthlete(athleteId)" in new_lanes,
            "Staged lane protections missing")
    old_helpers = section(live, "    function isLinkedParent(athleteUid) {", "    function staffHasLocation(")
    new_helpers = section(reviewed, "    function guardianLinkState(link, athleteUid) {", "    function staffHasLocation(")
    require("revokedAt" in new_helpers and "missing_athlete_repair_artifact" in new_helpers
            and "function isLinkedParent(athleteUid)" in new_helpers,
            "Staged guardian revocation protections missing")
    location_start = "    function staffHasLocation("
    location_end = "    function isCoachAssignedToAthlete("
    old_location = section(live, location_start, location_end)
    new_location = section(reviewed, location_start, location_end)
    require("locationId.size() > 0" in new_location,
            "Staged Coach location guard missing")
    assignment_start = "    function preservesCoachOwnedConditioningAssignment("
    assignment_end = "    function isOperationalStaff("
    old_assignment = section(live, assignment_start, assignment_end)
    new_assignment = section(reviewed, assignment_start, assignment_end)
    require(new_assignment.count(".affectedKeys()") == 2 and ".changedKeys()" not in new_assignment,
            "Staged Coach assignment field guard missing")
    changes = [
        (old_athlete, new_athlete), (old_lanes, new_lanes), (old_helpers, new_helpers),
        (old_location, new_location), (old_assignment, new_assignment),
    ]
    for old, new in changes:
        live = replace_once(live, old, new)
    return live

def main(production, staging, output):
    require(sha(production.read_bytes()) == "ac0494ede018a3b2ff7658d719fcab99b4d71b7e35d7bb3b06dea2d0b1d5096e",
            "Production baseline artifact differs")
    with zipfile.ZipFile(production) as archive:
        receipt = json.loads(archive.read("receipt.json"))
        live = archive.read("rollback.firestore.rules")
    require(receipt["status"] == "PASS_READ_ONLY_BASELINE" and receipt["deploymentAuthorized"] is False
            and receipt["project"] == "sandmandashboard"
            and sha(live) == receipt["firestore"]["baselineSha256"], "Production Rules evidence differs")
    reviewed = staging.read_bytes()
    require(sha(reviewed) == "3eff260992afbe90d5973b50dba51eb51b8ed25370df67c4917fc3844b7df36f",
            "Reviewed staging Rules differ")
    final = candidate(live.decode(), reviewed.decode()).encode()
    output.write_bytes(final)
    print(json.dumps({"status":"CANDIDATE_ONLY","deploymentAuthorized":False,
                      "baselineSha256":sha(live),"stagingSha256":sha(reviewed),"candidateSha256":sha(final)}))

if __name__ == "__main__":
    main(*(Path(arg) for arg in sys.argv[1:]))
