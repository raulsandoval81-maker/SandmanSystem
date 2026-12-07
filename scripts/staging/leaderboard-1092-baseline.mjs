import { pathToFileURL } from 'node:url';

const project = 'sandman-combat-staging';
const site = 'sites/' + project;
const endpoint = 'projects/' + project + '/locations/us-central1/functions/getAthleteLeaderboard';
const hosting = 'https://firebasehosting.googleapis.com/v1beta1/';
const functions = 'https://cloudfunctions.googleapis.com/v2/';
const workflow = 'raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main';

export async function baseline(env, request = fetch) {
  if (env.GITHUB_WORKFLOW_REF !== workflow || env.GITHUB_RUN_ATTEMPT !== '1' ||
      env.CONFIRM_PROJECT !== project || env.ATHLETE_OS_RELEASE_ID !== 'leaderboard-1092' ||
      env.ATHLETE_OS_ACTION !== 'athlete-os-compare-readonly' || env.GITHUB_SHA !== env.ATHLETE_OS_SOURCE ||
      !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || '') || !env.LEADERBOARD_STAGING_TOKEN) {
    throw new Error('Wrong staging scope or no staging identity');
  }
  const headers = { Authorization: 'Bearer ' + env.LEADERBOARD_STAGING_TOKEN };
  const get = url => request(url, { method: 'GET', redirect: 'error', headers, signal: AbortSignal.timeout(15000) });
  async function json(url) {
    const response = await get(url);
    if (!response.ok) throw new Error('Hosting baseline read returned HTTP ' + response.status);
    return response.json();
  }
  async function latest() {
    const result = await json(hosting + site + '/channels/live/releases?pageSize=1');
    const release = result.releases?.[0];
    const name = release?.name;
    const version = release?.version?.name;
    if (!name || !version ||
        !/^sites\/sandman-combat-staging\/(?:channels\/live\/)?releases\/[a-zA-Z0-9_-]+$/.test(name) ||
        !/^sites\/sandman-combat-staging\/versions\/[a-zA-Z0-9_-]+$/.test(version)) {
      throw new Error('Current live-channel staging release is unverified');
    }
    return { release: name, rollbackVersion: version };
  }
  const start = await latest();
  const version = await json(hosting + start.rollbackVersion + '?fields=name,status');
  if (version.name !== start.rollbackVersion || version.status !== 'FINALIZED') {
    throw new Error('Staging rollback version is not finalized');
  }
  const result = await get(functions + endpoint + '?fields=name,state,environment');
  let callable;
  if (result.status === 404 && (await result.json()).error?.status === 'NOT_FOUND') {
    callable = { name: endpoint, exists: false };
  } else {
    if (!result.ok) throw new Error('Callable metadata read returned HTTP ' + result.status);
    const meta = await result.json();
    if (meta.name !== endpoint || meta.environment !== 'GEN_2' || meta.state !== 'ACTIVE') {
      throw new Error('Unexpected staging callable identity or state');
    }
    callable = { name: endpoint, exists: true, environment: meta.environment, state: meta.state };
  }
  if (JSON.stringify(await latest()) !== JSON.stringify(start)) throw new Error('Staging Hosting baseline changed during the check');
  return { result: 'PASS_READ_ONLY', project, source: env.GITHUB_SHA, ...start, callable };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await baseline(process.env)));
  } catch (error) {
    console.error('STOP: ' + error.message);
    process.exitCode = 1;
  }
}
