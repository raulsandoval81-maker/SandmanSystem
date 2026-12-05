const characterSegments = ["Self", "Teammates", "Team", "Competition", "Leadership", "Legacy"];

export function spartanCardLabel(state = {}) {
  const { level, nextSessionN, session, complete } = state || {};
  if (complete === true) return "Spartan · Complete";
  if (!session || !Number.isInteger(level) || level < 1 || level > 3 ||
      !Number.isInteger(nextSessionN) || nextSessionN < 1 || nextSessionN > 120 ||
      Math.ceil(nextSessionN / 40) !== level || session.level !== level ||
      session.sessionN !== nextSessionN) return "Spartan";
  return `Spartan · Level ${level} · Session ${nextSessionN}`;
}

export function characterCardLabel(context = {}) {
  const { segmentId, missionN } = context || {};
  const match = /^segment([1-6])$/.exec(segmentId || "");
  if (!match) return "Character";
  const n = Number(match[1]);
  const title = `Character ${n} · ${characterSegments[n - 1]}`;
  if (!Number.isInteger(missionN) || missionN < 1 || missionN > 40) return title;
  return `${title} · Session ${missionN}`;
}
