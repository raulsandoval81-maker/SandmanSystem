import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { selectPlayableQuestions } from "../../public/assets/js/combat-iq/question-bank.js";

const catalog = JSON.parse(await readFile(resolve("public/data/combat-iq/v2/catalog.json"), "utf8"));
let failed = false;
for (const pack of catalog.packs) {
  if (pack.publicationStatus !== "published") continue;
  const filename = resolve("public", pack.url.replace(/^\//, ""));
  const bank = JSON.parse(await readFile(filename, "utf8"));
  const selected = selectPlayableQuestions(bank, { sport: pack.sport, audience: "Athlete IQ", ownerAuthorizedFoundationsBankId:pack.id });
  if (selected.rejected.length || !selected.questions.length) {
    failed = true;
    console.error(`${pack.id}: ${selected.rejected.length} rejected, ${selected.questions.length} playable`);
  } else console.log(`${pack.id}: ${selected.questions.length} playable, authorized questions`);
}
if (failed) process.exitCode = 1;
