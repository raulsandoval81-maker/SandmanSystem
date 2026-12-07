// Offline packaging only. This file has no cloud credentials, endpoints, or deploy commands.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const project = 'sandman-combat-staging';
const candidate = '87e4d01b680881200dc096ad3cf9035ec58531da';
const endpoint = 'getAthleteLeaderboard';
const inputs = {
  "functions/src/index.ts": "e3a51060e18c51984743bacb77546f0d513868da",
  "functions/src/modules/athlete/getAthleteLeaderboard.ts": "8bcdab5f4fcd8276556527904093d8dd2fac93bc",
  "functions/src/services/athleteLeaderboard.ts": "1bbab4557fd71af1ae59b610bfab5e9e3ff0c8bb",
  "public/athletes/leaderboard/leaderboard.app.js": "e1d741475717947553c8078e6ae29d064f3f85e3",
  "public/athletes/leaderboard/teen/index.html": "0ce40443fa235bac8e33b1319f10f8b9a0861991",
  "public/athletes/leaderboard/youth/index.html": "1e238d1f0e2644e6ae5b07b1b4cfd4b54f064948",
  "functions/package.json": "0ef44171d9f3124321ab9bd377f40f9b53d0f376",
  "functions/package-lock.json": "b13aa3652fe199022435d9c43180a5f2ba081eab"
};
const [source, requestedProject, mode, ...rest] = process.argv.slice(2);
if (!source || requestedProject !== project || rest.length || (mode && mode !== 'repair-615')) {
  throw new Error('Usage: node leaderboard-1092-package.mjs <candidate source directory> sandman-combat-staging');
}
const root = resolve(source);
const digest = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const sourceByPath = new Map(Object.entries(inputs).map(([name, expected]) => {
  const bytes = readFileSync(join(root, name));
  const actual = digest('sha1', Buffer.concat([Buffer.from('blob ' + bytes.length + '\0'), bytes]));
  if (actual !== expected) throw new Error('Candidate file mismatch: ' + name);
  return [name, bytes];
}));
const output = mkdtempSync(join(tmpdir(), 'leaderboard-1092-staging-'));
const functions = join(output, 'functions');
const deps = join(root, 'functions', 'node_modules');
const functionSource = ['src/modules/athlete/getAthleteLeaderboard.ts', 'src/services/athleteLeaderboard.ts'];
const packageFiles = {};
function put(relative, bytes, include = true) {
  const dest = join(output, relative);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, bytes, { flag: 'wx' });
  if (include) packageFiles[relative] = digest('sha256', bytes);
}
try {
  for (const [name, bytes] of sourceByPath) {
    if (name.startsWith('public/')) put('hosting-overlay/' + name.slice('public/'.length), bytes);
  }
  const pkg = JSON.parse(sourceByPath.get('functions/package.json'));
  pkg.main = 'entry.cjs';
  delete pkg.scripts;
  put('functions/package.json', JSON.stringify(pkg, null, 2) + '\n');
  put('functions/package-lock.json', sourceByPath.get('functions/package-lock.json'));
  if (mode === 'repair-615') put('functions/entry.cjs', readFileSync(new URL('./leaderboard-staging-runtime.cjs', import.meta.url)));
  else put('functions/entry.cjs', '"use strict";\nif (process.env.GCLOUD_PROJECT !== "sandman-combat-staging") throw new Error("Staging project required");\nrequire("firebase-admin/app").initializeApp();\nmodule.exports = { getAthleteLeaderboard: require("./lib/modules/athlete/getAthleteLeaderboard").getAthleteLeaderboard };\n');
  for (const name of functionSource) put('functions/' + name, sourceByPath.get('functions/' + name), false);
  put('functions/tsconfig.json', JSON.stringify({
    compilerOptions: {target: 'ES2020', module: 'commonjs', outDir: 'lib', rootDir: 'src', strict: true, esModuleInterop: true},
    files: functionSource
  }), false);
  const stagedDeps = join(functions, 'node_modules');
  symlinkSync(deps, stagedDeps, 'dir');
  execFileSync(process.execPath, [join(deps, 'typescript', 'bin', 'tsc'), '-p', functions], {stdio: 'inherit'});
  execFileSync(process.execPath, ['-e', 'const x=require("./entry.cjs"); if(Object.keys(x).join()!=="getAthleteLeaderboard"||typeof x.getAthleteLeaderboard!=="function") process.exit(1)'], {
    cwd: functions, stdio: 'inherit', env: {PATH: process.env.PATH, GCLOUD_PROJECT: project}
  });
  unlinkSync(stagedDeps);
  rmSync(join(functions, 'src'), {recursive: true});
  unlinkSync(join(functions, 'tsconfig.json'));
  for (const file of ['lib/modules/athlete/getAthleteLeaderboard.js', 'lib/services/athleteLeaderboard.js']) {
    packageFiles['functions/' + file] = digest('sha256', readFileSync(join(functions, file)));
  }
  put('receipt.json', JSON.stringify({
    disposition: 'OFFLINE_PACKAGE_ONLY', project, hostingSite: project, candidate, endpoint, files: packageFiles
  }, null, 2) + '\n', false);
  console.log(output);
} catch (error) {
  rmSync(output, {recursive: true, force: true});
  throw error;
}
