const MARKER = "Spartan workout results";
const ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function repCount(value) {
  const cleaned = String(value ?? "").trim().toLowerCase().replace(/[.!?]+$/, "")
    .replace(/\s+reps?$/, "").replaceAll("-", " ");
  if (/^\d{1,3}$/.test(cleaned)) return Number(cleaned);
  if (ones.includes(cleaned)) return ones.indexOf(cleaned);
  const parts = cleaned.split(/\s+/);
  const ten = tens.indexOf(parts[0]);
  const unit = ones.indexOf(parts[1]);
  if (ten >= 2 && (parts.length === 1 || parts.length === 2 && unit > 0 && unit < 10)) {
    return 10 * ten + (parts.length === 2 ? unit : 0);
  }
  return null;
}

const safeMove = name => String(name).replace(/\s+/g, " ").trim().slice(0, 72);
const valid = n => Number.isInteger(n) && n >= 0 && n <= 999;

export function bestReps(moves, rows) {
  const best = new Map();
  for (const row of rows) moves.forEach((name, i) => {
    if (valid(row[i])) best.set(name, Math.max(best.get(name) ?? 0, row[i]));
  });
  return [...best].map(([name, n]) => `${safeMove(name)}: ${n}`);
}

export function bestRound(moves, rows) {
  const complete = rows.map((row,i)=>({i, total:row.reduce((a,n)=>a+(valid(n)?n:0),0), valid:moves.every((_,j)=>valid(row[j]))})).filter(row=>row.valid);
  return complete.sort((a,b)=>b.total-a.total||a.i-b.i)[0] ?? null;
}

export function workoutEvidence(moves, rows) {
  const best = bestReps(moves, rows);
  // Preserve blank intervals; uncounted is not equivalent to zero.
  return [
    MARKER, "Best per move: " + (best.join(" · ") || "None recorded") + (bestRound(moves, rows) ? ` · Best round: ${bestRound(moves, rows).i+1} (${bestRound(moves, rows).total} reps)` : ""),
    "Move order: " + moves.map(safeMove).join(" · "),
    ...rows.map((row,i) => `Round ${i + 1}: ${moves.map((_,j) => valid(row[j]) ? row[j] : "—").join(", ")}`),
  ].join("\n");
}

export function splitSpartanEvidence(stored) {
  const original = String(stored ?? "").trim();
  const manual = /(?:^|\n\n)Best Set: ([^\r\n]{1,160})$/.exec(original);
  const evidence = manual ? original.slice(0, manual.index).trim() : original;
  const at = evidence.lastIndexOf("\n\n" + MARKER + "\nBest per move: ");
  const lines = at >= 0 ? evidence.slice(at + 2) : evidence.startsWith(MARKER + "\nBest per move: ") ? evidence : "";
  const rows = [];
  if (lines) for (const line of lines.split("\n").slice(3)) {
    const match = /^Round (\d{1,2}): (\d{1,3}|—)(?:, (\d{1,3}|—))*$/.exec(line);
    if (!match || Number(match[1]) !== rows.length + 1) return { response:evidence, manual:manual?.[1] || "", rows:[] };
    rows.push(line.slice(line.indexOf(":") + 2).split(", ").map(n => n === "—" ? null : Number(n)));
  }
  return { response:rows.length ? (at >= 0 ? evidence.slice(0,at) : "") : evidence, manual:manual?.[1] || "", rows };
}

// Recorded totals are distinct from fully recorded rounds; null is not zero.
export function recordedRoundTotals(rows) {
  return rows.map(row => {
    const counts = row.filter(valid);
    return { total: counts.reduce((sum, n) => sum + n, 0), count: counts.length, expected: row.length };
  });
}

export function mountWorkoutResults(root, moves, rounds, results) {
  if (!root) return null;
  const { editable, rows: saved = [] } = results;
  const rows = Array.from({length:rounds}, (_,i) =>
    moves.map((_,j) => valid(saved[i]?.[j]) ? saved[i][j] : null));
  const fields = [], values = [], bars = [], totals = [];
  const create = (tag, text = "", className = "") => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const heading = create("h3", "Workout summary");
  const hint = create("p", editable
    ? "Review or fill in reps before sending to Coach. Leave uncounted sets blank."
    : "Reps recorded with this workout.");
  const overall = create("p", "", "spartan-results-total");
  const best = create("p", "", "spartan-results-best");
  const chart = create("div", "", "spartan-results-chart");
  chart.setAttribute("aria-label", "Recorded reps by round");
  for (let r = 0; r < rounds; r++) {
    const row = create("div", "", "spartan-results-chart-row");
    const name = create("span", "R" + (r + 1));
    const track = create("span", "", "spartan-results-track");
    const bar = create("span", "", "spartan-results-bar");
    track.setAttribute("aria-hidden", "true");
    track.append(bar);
    const amount = create("span", "—", "spartan-results-amount");
    row.append(name, track, amount); chart.append(row);
    bars.push({bar, amount});
  }
  root.append(heading, hint, overall, chart);
  const edit = create("button", "Edit Results", "lesson-action");
  edit.type = "button";
  let editing = false;
  const updateEdit = () => {
    fields.forEach(input => input.hidden = !editing);
    if (editable) values.forEach(value => value.hidden = editing);
    edit.textContent = editing ? "Done Editing" : "Edit Results";
  };
  edit.addEventListener("click", () => {
    if (editing && fields.some(input => !input.validity.valid)) return;
    editing = !editing; updateEdit();
  });
  if (editable) root.append(edit);

  const wrapper = create("div", "", "spartan-results-table-wrap");
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", "Workout rep table, scroll to see all rounds");
  const table = create("table", "", "spartan-results-table");
  const header = create("thead"), headerRow = create("tr");
  const exerciseHead = create("th", "Exercise"); exerciseHead.scope = "col";
  headerRow.append(exerciseHead);
  for (let r = 0; r < rounds; r++) {
    const label = create("th", "R" + (r + 1)); label.scope = "col"; headerRow.append(label);
  }
  header.append(headerRow); table.append(header);
  const body = create("tbody");
  moves.forEach((move, m) => {
    const row = create("tr"), label = create("th", move); label.scope = "row"; row.append(label);
    for (let r = 0; r < rounds; r++) {
      const index = r * moves.length + m, cell = create("td");
      const value = create("span", "—"); values[index] = value; cell.append(value);
      if (editable) {
        const input = create("input");
        input.type = "number"; input.inputMode = "numeric";
        input.min = "0"; input.max = "999"; input.step = "1";
        input.setAttribute("aria-label", `Round ${r+1}, ${move} reps`);
        input.placeholder = "—"; input.value = rows[r][m] ?? "";
        input.addEventListener("input", () => {
          rows[r][m] = /^\d{1,3}$/.test(input.value) ? Number(input.value) : null;
          refresh();
        });
        fields[index] = input; cell.append(input);
      }
      row.append(cell);
    }
    body.append(row);
  });
  table.append(body);
  const footer = create("tfoot"), totalRow = create("tr"), totalLabel = create("th", "Recorded"); totalLabel.scope = "row";
  totalRow.append(totalLabel);
  for (let r = 0; r < rounds; r++) {
    const cell = create("td", "—"); totals.push(cell); totalRow.append(cell);
  }
  footer.append(totalRow); table.append(footer); wrapper.append(table);
  root.append(wrapper, best);

  function refresh() {
    const stats = recordedRoundTotals(rows);
    const sum = stats.reduce((n, r) => n + r.total, 0);
    const count = stats.reduce((n, r) => n + r.count, 0);
    const expected = rounds * moves.length;
    overall.textContent = count ? `${sum} recorded reps · ${count}/${expected} sets` : "No reps recorded.";
    const max = Math.max(1, ...stats.map(r => r.total));
    stats.forEach((r, i) => {
      const partial = r.count > 0 && r.count < r.expected;
      const display = r.count ? String(r.total) + (partial ? "*" : "") : "—";
      totals[i].textContent = display;
      bars[i].amount.textContent = display;
      bars[i].amount.setAttribute("aria-label", r.count ? `${r.total} reps, ${r.count} of ${r.expected} sets recorded` : "No sets recorded");
      bars[i].bar.style.width = (r.count ? r.total / max * 100 : 0) + "%";
      bars[i].bar.dataset.partial = String(partial);
    });
    const top = bestReps(moves, rows), round = bestRound(moves, rows);
    best.textContent = (stats.some(r => r.count && r.count < r.expected) ? "* Partial round. " : "")
      + (round ? `Best round: ${round.i+1} · ${round.total} reps.` : "Best round: no fully recorded round.")
      + (top.length ? " Best per move: " + top.join(" · ") : "");
    values.forEach((v, i) => {
      const r = Math.floor(i/moves.length), m = i % moves.length;
      v.textContent = rows[r][m] ?? "—";
      const max = Math.max(-1, ...rows.map(row => valid(row[m]) ? row[m] : -1));
      v.style.fontWeight = valid(rows[r][m]) && rows[r][m] === max ? "800" : "normal";
    });
  }
  if (editable) updateEdit();
  refresh();
  return {
    log(index, value) {
      const r = Math.floor(index/moves.length), m = index % moves.length;
      if (!editable || !valid(value) || rows[r]?.[m] !== null || !fields[index]) return false;
      rows[r][m] = value; fields[index].value = value; refresh(); return true;
    },
    evidence: () => workoutEvidence(moves, rows),
    lock() { editing = false; fields.forEach(input => input.disabled = true); edit.disabled = true; if (editable) updateEdit(); },
    hasInvalid: () => fields.some(input => !input.validity.valid),
    focus() { heading.tabIndex = -1; heading.focus(); },
  };
}
