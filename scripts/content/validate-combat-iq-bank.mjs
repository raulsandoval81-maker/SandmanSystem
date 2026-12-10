#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { selectPlayableQuestions, validateCombatIqQuestion } from "../../public/assets/js/combat-iq/question-bank.js";

const filename = resolve(process.argv[2] || "public/data/combat-iq/v1/wrestling-pilot.json");
const bank = JSON.parse(await readFile(filename, "utf8"));
const ids = new Set();
const errors = [];
for (const [index, question] of (bank.questions || []).entries()) {
  const validation = validateCombatIqQuestion(question);
  if (ids.has(question.id)) validation.errors.push(`duplicate question id: ${question.id}`);
  ids.add(question.id);
  if (question.publicationStatus === "published" && question.reviewStatus !== "source-verified") validation.errors.push("published content must be source-verified");
  for (const error of validation.errors) errors.push(`questions[${index}] ${question.id || "<missing id>"}: ${error}`);
}
const playable = selectPlayableQuestions(bank).questions;
if (!bank.bankId || !bank.bankVersion || bank.schemaVersion !== 1) errors.push("bank metadata is incomplete or unsupported");
if (!playable.length) errors.push("bank contains no playable questions");
if (errors.length) { console.error(errors.join("\n")); process.exitCode = 1; }
else console.log(`${filename}: ${bank.questions.length} valid, ${playable.length} playable`);

export const validatedBankUrl = pathToFileURL(filename).href;
