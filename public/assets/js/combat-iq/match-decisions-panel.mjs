import { createMatchDecisionsSession } from "./match-decisions-session.mjs";
import { MATCH_DIFFICULTIES } from "./match-decisions.mjs";

const title = name => name[0].toUpperCase() + name.slice(1);

export function mountMatchDecisionsPanel(host, context, { onBack = () => {} } = {}) {
  const session = createMatchDecisionsSession(context);
  if (!session.access().beginner) return false;
  const doc = host.ownerDocument;
  function element(tag, text) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, callback, kind = "primary") {
    const node = element("button", text);
    node.type = "button";
    node.className = kind === "primary" ? "combat-iq-primary" : "combat-iq-" + kind;
    node.addEventListener("click", callback);
    return node;
  }
  function show(...nodes) { host.replaceChildren(...nodes); nodes[0]?.focus(); }
  function heading(text) {
    const node = element("h2", text);
    node.tabIndex = -1;
    return node;
  }
  function menu(preferred = "beginner") {
    const access = session.access();
    const select = element("select");
    const label = element("label", "Difficulty ");
    label.className = "combat-iq-match-difficulty";
    label.append(select);
    for(const d of MATCH_DIFFICULTIES) {
      const option = element("option", title(d));
      option.value = d;
      option.disabled = !access[d];
      select.append(option);
    }
    select.value = access[preferred] ? preferred : "beginner";
    show(heading("IQ 1 · Match Decisions"), label,
      button("Classic · 5 scenarios", () => play(select.value, "classic")),
      button("Qualifying Round", () => confirm(select.value)),
      button("Back to Foundations", onBack, "secondary"));
  }
  function confirm(difficulty) {
    show(heading("Qualifying Round"), element("p", "Score 85 out of 100 across 20 different scenarios. A pass opens the next difficulty when it is ready."),
      button("Start qualifying", () => play(difficulty,"qualifying")),
      button("Back", () => menu(difficulty), "secondary"));
  }
  function play(difficulty, kind) {
    const run = session.start(difficulty,kind);
    function render() {
      const q = run.question();
      if (!q) {
        const result = run.finish();
        const status = kind === "classic" ? "Practice complete" : result.passed ? "Passed" : "Not yet passed";
        const review = result.review ? element("details") : null;
        if (review) {
          const items = element("ol");
          for (const card of result.review) {
            items.append(element("li", card.prompt + " " + card.points + " of 5 points. " + card.feedback));
          }
          review.append(element("summary", "Review your answers"), items);
        }
        show(heading(status), element("p", result.points + " out of " + result.possible + " points"),
          ...(result.unlockDifficulty ? [element("p", title(result.unlockDifficulty) + " unlocked.")] : []),
          ...(review ? [review] : []),
          button(kind === "classic" ? "Replay Classic" : "Try qualifying again",
            () => kind === "classic" ? play(difficulty,kind) : confirm(difficulty)),
          button("Choose another round", () => menu(result.unlockDifficulty || difficulty), "secondary"));
        return;
      }
      const p = run.progress();
      const feedback = element("p");
      feedback.setAttribute("aria-live", "polite");
      const next = button(p.number === p.total ? "See result" : "Next scenario", () => { if (run.next()) render(); });
      next.hidden = true;
      const order = [...q.answerOptions];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const options = order.map(option => button(option.text, () => {
        const answer = run.answer(option.id);
        if (!answer) return;
        options.forEach(o => { o.disabled = true; });
        feedback.textContent = kind === "classic"
          ? answer.points + " of 5 points. " + answer.feedback : "Answer recorded.";
        next.hidden = false;
        next.focus();
      }, "choice"));
      show(heading("Scenario " + p.number + " of " + p.total), element("p", q.prompt),
        ...options, feedback, next, button("Leave round", () => menu(difficulty), "secondary"));
    }
    render();
  }
  menu();
  return true;
}
