import { readFile } from "node:fs/promises";
import { planFoundationsRound, IQ_MINIMUM_PER_DIFFICULTY } from "../../public/assets/js/combat-iq/foundations-next.js";
import { selectPlayableQuestions } from "../../public/assets/js/combat-iq/question-bank.js";

const root = new URL("../../", import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const catalog = await json("public/data/combat-iq/v2/catalog.json");
const foundations = [
  ["usaw-kids-folkstyle-2027", [7, 8, 9, 10, 11, 12, 13]],
  ["cif-central-hs-folkstyle-2027", [14, 15, 16, 17, 18]],
  ["ifma-youth-core-2026", [8, 9, 10, 11, 12, 13, 14, 15, 16, 17]],
  ["usa-boxing-core-2026", [14, 15, 16, 17, 18, 25, 45, 65, 120]],
];
let ready = true;
for (const [id, ages] of foundations) {
  const pack = catalog.packs.find((entry) => entry.id === id);
  if (pack?.publicationStatus !== "published" || pack.reviewStatus !== "source-verified" || !pack.url) {
    console.log(`${id}: no reviewed, published pack`);
    ready = false;
    continue;
  }
  const bank = await json("public" + pack.url);
  const incomplete = [];
  for (const age of ages) {
    const eligible = selectPlayableQuestions(bank, { age, sport: pack.sport, audience: "Athlete IQ" }).questions;
    const beginner = eligible.filter((q) => q.difficulty === 1 || q.difficulty === 2);
    const plan = planFoundationsRound(eligible, "beginner");
    if (plan.classic.length + plan.qualifying.length !== IQ_MINIMUM_PER_DIFFICULTY) incomplete.push(`${age}: ${beginner.length}`);
  }
  if (incomplete.length) {
    ready = false;
    console.log(`${id}: incomplete Beginner pools (age: eligible count): ${incomplete.join(", ")}`);
  } else console.log(`${id}: Beginner round sizes pass across the test ages`);
}
if (!ready && process.argv.includes("--require-ready")) process.exitCode = 1;
