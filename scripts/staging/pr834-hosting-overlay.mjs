import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';

const mode = process.argv[2];
const project = 'sandman-combat-staging';
const site = `sites/${project}`;
const profiles = {
  studio: {
    "candidateSha": "e3cb540ca32ffd281afca3a4bec005f23331aa5f",
    "approval": "APPROVE_STUDIO_ONLY_E3CB540C_STAGING",
    "targets": [
        [
            "/coaches/curriculum/curriculum.html",
            "5fdc15c3fd776508427ca092d33bb7eff3e196f80ba2f7c30cd38a06e325204a"
        ],
        [
            "/coaches/curriculum/studio.html",
            "ff1a9bf3d6fc1274d55a61ce0b33f9514ff7e8e443d7fabdcb1904b3288c34f0"
        ]
    ],
    "additions": [
        "/coaches/curriculum/studio.html"
    ]
},
  sprint3group: {
    approval: 'APPROVE_SPRINT3_STAGING_SKILL_CHECK_AND_FOUR_HOSTING',
    candidateSha: '9248bfc4b25e1da2ad95e7a4cbbc29da05db9ba3',
    targets: [
      ['/coaches/logs/practice-log.html', 'blob:2017701d1376ed7c898de0b94909b0519e3877ed'],
      ['/coaches/logs/practice-log.js', 'blob:eaa4926f686a5155670f204521c2f788af5f8532'],
      ['/coaches/logs/group-skill-assessment-policy.mjs', 'blob:9c62c29eacc0431c7b29c20a7080356fd4da8239'],
      ['/coaches/logs/group-skill-assessment-review.mjs', 'blob:9fdb0c7cabebdd9dc26e26e242cbebfa1805ae05'],
    ],
    additions: [
      '/coaches/logs/group-skill-assessment-policy.mjs',
      '/coaches/logs/group-skill-assessment-review.mjs',
    ],
  },
  pr834: {
    candidateSha: '4608313bd1966a322edba134def6d4e6cf2bcb40',
    approval: 'APPROVE_PR834_STAGING_ATHLETE_DASHBOARD_ONLY',
    targets: [
      ['/assets/js/athlete-self-context.js', '1470282f4f0614f035c51d8d9a1e6d299388e9bd403d0050157cd7c66f17d150'],
      ['/athletes/hub/mini-hub.html', 'd3cca2b9fc858593d7d81ba00a780dc8e64494cce1c5ba375a11bcee79d2756a'],
    ],
  },
  pr837: {
    candidateSha: 'bbf3e9c054371cb72a2f69a1b64e0bce6baf0565',
    approval: 'APPROVE_PR837_STAGING_ATHLETE_RESOLVER_ONLY',
    targets: [
      ['/assets/js/athlete-self-context.js', '4d2cabb1a1e161ff6268e5c638c4a2173f35e86b88717e599ef74f4a16823801'],
    ],
  },
  pr841: {
    candidateSha: 'db4daa7bbaa1c234b5e019975c3eadec539fe224',
    approval: 'APPROVE_PR841_STAGING_ATHLETE_IDENTITY_ONLY',
    targets: [
      ['/assets/js/athlete-nav.js', '3a44e224c92159609bb3c547a19181e64252fcf61496bae3ff3061a0539ecc7f'],
      ['/assets/js/athlete-self-context.js', '19122594ee5f88d3af5a0270a9f3309ce2181ac5ce62e4efd7e5d309825f2c34'],
    ],
  },
  sprint2settings: {
    candidateSha: '94e27e3561301d09e9b93be6125f07c0d0139635',
    approval: 'APPROVE_SPRINT2_SETTINGS_TWO_FILE_STAGING_ONLY',
    targets: [
      ['/assets/js/athlete-nav.js', 'blob:5394d15e2cd4dfc9ca28bfa2b9509354a39c50eb'],
      ['/assets/css/athlete-ui.css', 'blob:c5e0b946496d39d370e622c9aa7bdfa06a327790'],
    ],
  },
  sprint1storage: {
    candidateSha: '25fdba71505416c68f8c6d235f6e7389c3b92e91',
    approval: 'APPROVE_SPRINT1_STORAGE_ONE_FILE_STAGING_ONLY',
    targets: [
      ['/assets/js/athlete-journey-routes.js', 'blob:d7cb773025a6b0218be6a6f83046c14a2ee4fcff'],
    ],
  },
};
const profileName = process.env.P0_HOSTING_PROFILE || 'pr834';
const profile = profiles[profileName];
assert(profile, 'Unknown P0 Hosting profile');
const {candidateSha, approval} = profile;
const targets = new Map(profile.targets);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

assert(['preflight', 'deploy'].includes(mode));
assert.equal(process.env.CONFIRM_PROJECT, project);
assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
assert.equal(process.env.GITHUB_WORKFLOW_REF,
  'raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main');
if (mode === 'deploy') {
  if (profileName === 'sprint3group') assert(['sprint3-group-skill-deploy', 'sprint3-group-skill-resume-hosting'].includes(process.env.SPRINT3_ACTION));
  assert.equal(process.env.APPROVAL, approval);
}
assert.equal(execFileSync('git', ['-C', 'candidate', 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(), candidateSha);

const assets = new Map([...targets].map(([path, rawHash]) => {
  const bytes = readFileSync('candidate/public' + path);
  const verifiedHash = sha256(bytes);
  if (rawHash.startsWith('blob:')) {
    const blob = execFileSync('git', ['-C', 'candidate', 'hash-object', 'public' + path],
      {encoding: 'utf8'}).trim();
    assert.equal(blob, rawHash.slice(5), 'Pinned candidate Git blob mismatch: ' + path);
  } else {
    assert.equal(verifiedHash, rawHash, 'Candidate hash mismatch: ' + path);
  }
  const zipped = gzipSync(bytes, {mtime: 0});
  return [path, {rawHash: verifiedHash, hostingHash: sha256(zipped), zipped}];
}));
const token = execFileSync('gcloud', ['auth', 'print-access-token'], {encoding: 'utf8'}).trim();
assert(token, 'No staging credential');
const api = 'https://firebasehosting.googleapis.com/v1beta1/';

async function call(resource, method = 'GET', body, contentType = 'application/json') {
  const response = await fetch(resource.startsWith('https:') ? resource : api + resource, {
    method, redirect: 'error',
    headers: {Authorization: 'Bearer ' + token, ...(body ? {'Content-Type': contentType} : {})},
    body: body === undefined ? undefined : contentType === 'application/json' ? JSON.stringify(body) : body,
  });
  assert(response.ok, `Hosting ${method} failed with HTTP ${response.status}`);
  return contentType === 'application/json' ? response.json() : undefined;
}

async function activeRelease() {
  const {releases} = await call(site + '/releases?pageSize=1');
  const release = releases?.[0];
  assert(release?.name?.startsWith(site + '/releases/'), 'Active release missing');
  assert.match(release.version?.name ?? '', /^sites\/sandman-combat-staging\/versions\/[\w-]+$/);
  return {release: release.name, version: release.version.name};
}

async function manifest(versionName) {
  const files = new Map();
  const pageTokens = new Set();
  let pageToken;
  do {
    const query = new URLSearchParams({pageSize: '1000'});
    if (pageToken) query.set('pageToken', pageToken);
    const page = await call(versionName + '/files?' + query);
    for (const file of page.files ?? []) {
      assert(file.path?.startsWith('/') && !files.has(file.path));
      assert.equal(file.status, 'ACTIVE');
      assert.match(file.hash, /^[a-f0-9]{64}$/);
      files.set(file.path, file.hash);
    }
    pageToken = page.nextPageToken;
    if (pageToken) {
      assert(!pageTokens.has(pageToken));
      pageTokens.add(pageToken);
    }
  } while (pageToken);
  return files;
}

const baseline = await activeRelease();
if (mode === 'deploy') assert.deepEqual(baseline, {
  release: process.env.EXPECTED_RELEASE, version: process.env.EXPECTED_VERSION,
}, 'Approved Hosting baseline changed');
const version = await call(baseline.version);
assert.equal(version.status, 'FINALIZED');
const live = await manifest(baseline.version);
assert.deepEqual(await activeRelease(), baseline, 'Active release changed during inventory');
let config = version.config;
if (profileName === 'studio') {
  if (mode === 'deploy') assert.equal(process.env.STUDIO_ACTION, 'studio-deploy');
  assert(['studio-preflight', 'studio-deploy'].includes(process.env.STUDIO_ACTION));
  const before = {baseline, config, files: Object.fromEntries([...live].sort())};
  const receipt = JSON.stringify(before);
  if (mode === 'preflight') writeFileSync('studio-before/hosting.json', receipt);
  else assert.equal(receipt, readFileSync('studio-before/hosting.json', 'utf8'), 'Hosting baseline drift');
  assert(!live.has('/coaches/curriculum/studio.html'));
  const original = execFileSync('git',['-C','candidate','show','e48a0d8c7afa72c4a78915e4eb5f64031038e2d1:public/coaches/curriculum/curriculum.html']);
  assert.equal(live.get('/coaches/curriculum/curriculum.html'), sha256(gzipSync(original)), 'Live Notes differs from reviewed parent');
  assert(![...live.keys()].some(path => path.startsWith('/coach/studio/')));
  // Reject any route whose literal prefix cannot rule out overlap.
  for (const rule of [...(config.rewrites ?? []), ...(config.redirects ?? [])]) {
    const prefix = /^\/?[a-zA-Z0-9_/-]+/.exec(rule.glob ?? '')?.[0];
    assert(prefix && !rule.regex && !'/coach/studio/'.startsWith(prefix) && !prefix.startsWith('/coach/studio/'), 'Ambiguous Hosting route');
  }
  config = {...config, rewrites: [...(config.rewrites ?? []), {glob:'/coach/studio/**', run:{serviceId:'coachcurriculumstudio', region:'us-central1'}}]};
}
const proposed = new Map(live);
for (const [path, asset] of assets) {
  assert(live.has(path) || profile.additions?.includes(path), 'Target missing from active manifest: ' + path);
  proposed.set(path, asset.hostingHash);
}
const changedPaths = [...proposed].filter(([path, hash]) => live.get(path) !== hash).map(([path]) => path).sort();
assert.deepEqual(changedPaths, [...targets.keys()].sort());
const evidence = {site, baseline, rollback: baseline, candidateSha,
  rawHashes: Object.fromEntries([...assets].map(([path, asset]) => [path, asset.rawHash])), changedPaths, fileCount: live.size};
writeFileSync(`${profileName}-evidence.json`, JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence));
if (mode === 'preflight') process.exit(0);

assert(version.config && typeof version.config === 'object');
assert.deepEqual(await activeRelease(), baseline, 'Hosting baseline changed before version creation');
const created = await call(site + '/versions', 'POST', {config});
assert.match(created.name, /^sites\/sandman-combat-staging\/versions\/[\w-]+$/);
const entries = [...proposed];
for (let offset = 0; offset < entries.length; offset += 900) {
  const populated = await call(created.name + ':populateFiles', 'POST',
    {files: Object.fromEntries(entries.slice(offset, offset + 900))});
  for (const hash of populated.uploadRequiredHashes ?? []) {
    const asset = [...assets.values()].find(value => value.hostingHash === hash);
    assert(asset, 'Hosting requested an unrelated upload');
    const upload = new URL(populated.uploadUrl);
    assert.equal(upload.origin, 'https://upload-firebasehosting.googleapis.com');
    if (profileName === 'sprint3group' || profileName === 'studio') {
      assert.equal(upload.pathname.replace(/\/$/, ''), '/upload/' + created.name + '/files');
      assert(!upload.username && !upload.password && !upload.search && !upload.hash);
    }
    await call(upload.href.replace(/\/$/, '') + '/' + hash, 'POST', asset.zipped, 'application/octet-stream');
  }
}
await call(created.name + '?update_mask=status', 'PATCH', {status: 'FINALIZED'});
assert.deepEqual(await manifest(created.name), proposed);
if (profileName === "studio") assert.deepEqual((await call(created.name)).config, config);
assert.deepEqual(await activeRelease(), baseline, 'Hosting baseline changed before publish');
const released = await call(site + '/releases?' + new URLSearchParams({versionName: created.name}), 'POST', {});
const after = await activeRelease();
assert.deepEqual(after, {release: released.name, version: created.name});
assert.deepEqual(await manifest(after.version), proposed);
for (const [path, asset] of assets) {
  const response = await fetch(`https://${project}.web.app${path}?release=${encodeURIComponent(after.release)}`,
    {redirect: 'error', headers: {'Cache-Control': 'no-cache'}});
  assert(response.ok);
  assert.equal(sha256(Buffer.from(await response.arrayBuffer())), asset.rawHash, 'Published hash mismatch: ' + path);
}
writeFileSync(`${profileName}-deployed.json`, JSON.stringify({...evidence, after}, null, 2) + '\n');
console.log(JSON.stringify({after, rollback: baseline, verifiedLiveHashes: Object.fromEntries([...assets].map(([path, asset]) => [path, asset.rawHash]))}));
