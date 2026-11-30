import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  loadRelease,
  SPARTAN_VALIDATION_RELEASE_ID,
  validateRelease,
} from "./exact-sha-release-policy.mjs";

export async function verifySpartanValidationSource(sourceRoot, context) {
  const git = (...args) => execFileSync("git", ["-C", sourceRoot, ...args], { encoding: "utf8" }).trim();
  const checkedOutSha = git("rev-parse", "HEAD");
  const release = validateRelease(await loadRelease(SPARTAN_VALIDATION_RELEASE_ID), {
    ...context,
    checkedOutSha,
  });
  if (git("rev-parse", "HEAD^1") !== release.requiredAncestorSha) {
    throw new Error("The Sprint 4 merge parent does not match the reviewed baseline.");
  }
  const files = git("diff", "--name-only", release.requiredAncestorSha, checkedOutSha, "--").split("\n");
  if (JSON.stringify(files) !== JSON.stringify(release.allowedChangedFiles)) {
    throw new Error("The Sprint 4 source diff does not match the reviewed file allowlist.");
  }
  for (const [file, expected] of Object.entries({
    ...release.changedFileSha256,
    ...release.baselineDependencySha256,
  })) {
    const sha256 = createHash("sha256").update(await readFile(path.resolve(sourceRoot, file))).digest("hex");
    if (sha256 !== expected) throw new Error(`Sprint 4 source fingerprint mismatch: ${file}`);
  }
  return {
    releaseId: release.releaseId,
    applicationSha: checkedOutSha,
    projectId: release.projectId,
    validationOnly: true,
    callableReviewTargets: release.functions,
    hostingOverlay: Object.fromEntries(release.hostingFiles.map(file => [file, release.changedFileSha256[file]])),
    unchangedHostingDependenciesToVerify: release.baselineDependencySha256,
    rulesCandidate: { path: release.rulesCandidate, sha256: release.changedFileSha256[release.rulesCandidate] },
    verifiedChangedFiles: files.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const evidence = await verifySpartanValidationSource(process.argv[2], {
    repository: process.env.GITHUB_REPOSITORY,
    workflowRef: process.env.GITHUB_WORKFLOW_REF,
    projectId: process.env.CONFIRM_PROJECT,
    action: process.env.RELEASE_ACTION,
  });
  console.log(JSON.stringify(evidence, null, 2));
}
