import assert from "node:assert/strict";
import { test } from "node:test";
import { requireAcceptanceJournal } from "../scripts/honor-1221-staging-acceptance.mjs";

const prefix = {project:"sandman-combat-staging",candidate:"91987c097e527c7c56e9010136fc2230b32ce410"};
const revision="xphttp-00006-luv";
const initial={...prefix,stage:"STOP_RECONCILE_IF_INTERRUPTED"};
const backend={...prefix,stage:"HONOR_STAGING_BACKEND_BYTES_VERIFIED",revision};
const starting={...prefix,stage:"START_HONOR_SYNTHETIC_ACCEPTANCE"};
test("acceptance consumes the exact sequence the installer writes",()=>{
  requireAcceptanceJournal([initial,backend,starting],revision);
  assert.throws(()=>requireAcceptanceJournal([initial,backend],revision));
  assert.throws(()=>requireAcceptanceJournal([initial,starting,backend],revision));
  assert.throws(()=>requireAcceptanceJournal([initial,starting,backend,starting],revision));
  assert.throws(()=>requireAcceptanceJournal([initial,backend,starting],"another-revision"));
  assert.throws(()=>requireAcceptanceJournal([initial,backend,{...starting,project:"sandmandashboard"}],revision));
});
