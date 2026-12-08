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

export function mountWorkoutResults(root, moves, rounds, results) {
  if (!root) return null;
  const { editable, rows: saved = [] } = results;
  const rows = Array.from({length:rounds}, (_,i) =>
    moves.map((_,j) => valid(saved[i]?.[j]) ? saved[i][j] : null));
  const fields = [];
  const heading = document.createElement("h3");
  heading.textContent = "Workout summary";
  const hint = document.createElement("p");
  hint.textContent = editable
    ? "Review or fill in reps before sending to Coach. Leave uncounted sets blank."
    : "Reps recorded with this workout.";
  const best = document.createElement("p");
  function refresh() {
    const top = bestReps(moves, rows);
    const round=bestRound(moves,rows);
    best.textContent = (round ? `Best round: ${round.i+1} · ${round.total} reps.` : "Best round: no fully recorded round.") + (top.length ? " Best per move: " + top.join(" · ") : " No reps recorded.");
    values.forEach((v,i)=>{const r=Math.floor(i/moves.length),m=i%moves.length; v.textContent=rows[r][m]??"—"; const max=Math.max(-1,...rows.map(row=>valid(row[m])?row[m]:-1)); v.style.fontWeight=valid(rows[r][m])&&rows[r][m]===max?"800":"normal";});
  }
  root.append(heading, hint);
  const edit = document.createElement("button");
  edit.type = "button"; edit.className="lesson-action"; edit.textContent="Edit Results";
  const values=[];
  let editing=false;
  const updateEdit=()=>{fields.forEach(input=>input.hidden=!editing); values.forEach(value=>value.hidden=editing); edit.textContent=editing?"Done Editing":"Edit Results";};
  edit.addEventListener("click",()=>{if(editing && fields.some(input=>!input.validity.valid)) return; editing=!editing; updateEdit();});
  if(editable) root.append(edit);
  const list = document.createElement("div");
  list.className = "spartan-results-grid";
  for (let r = 0; r < rounds; r++) {
    const group = document.createElement("fieldset");
    const title = document.createElement("legend");
    title.textContent = `Round ${r+1}`;
    group.append(title);
    moves.forEach((move,m) => {
      const label = document.createElement("label");
      label.textContent = move;
      if (editable) {
        const input = document.createElement("input");
        input.type = "number";
        input.inputMode = "numeric";
        input.min = "0";
        input.max = "999";
        input.step = "1";
        input.setAttribute("aria-label",`Round ${r+1}, ${move} reps`);
        input.placeholder = "—";
        input.value = rows[r][m] ?? "";
        input.addEventListener("input",() => {
          rows[r][m] = /^\d{1,3}$/.test(input.value) ? Number(input.value) : null;
          refresh();
        });
        const value=document.createElement("span"); values[r*moves.length+m]=value;
        label.append(value,input);
        fields[r*moves.length+m] = input;
      } else {
        const value = document.createElement("span");
        value.textContent = rows[r][m] ?? "—";
        label.append(value);
      }
      group.append(label);
    });
    list.append(group);
  }
  root.append(list,best);
  if(editable) updateEdit();
  refresh();
  return {
    log(index, value) {
      const r = Math.floor(index/moves.length), m = index % moves.length;
      if (!editable || !valid(value) || rows[r]?.[m] !== null || !fields[index]) return false;
      rows[r][m] = value;
      fields[index].value = value;
      refresh();
      return true;
    },
    evidence: () => workoutEvidence(moves,rows),
    lock() {editing=false; fields.forEach(input=>input.disabled=true); edit.disabled=true; if(editable) updateEdit();},
    hasInvalid: () => fields.some(input => !input.validity.valid),
    focus() { heading.tabIndex = -1; heading.focus(); },
  };
}
