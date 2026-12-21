import { functions, httpsCallable } from "./firebase-init.js";

export async function challengeBlockAction(action, fields) {
  return (await httpsCallable(functions, "challengeBlockCall")({ action, ...fields })).data;
}

export async function renderChallengeBlock(container, athleteId, { coachTitle = false } = {}) {
  const card = document.createElement("section");
  card.className = "athlete-status-card";
  card.setAttribute("role", "status");
  card.hidden = true;
  container.append(card);
  try {
    const state = await challengeBlockAction("load", { athleteId });
    if (!card.isConnected || !state.required?.length) return;
    const title = document.createElement("strong");
    const status = document.createElement("p");
    const spanish = document.documentElement.dataset.athleteLanguage === "es";
    title.textContent = spanish ? "Bloque de retos" : "Challenge Block";
    if (coachTitle) {
      title.textContent = spanish ? "Bloque de retos del entrenador" : "Coach’s Challenge Block";
      const bonus = document.createElement("p");
      bonus.textContent = spanish ? "XP extra opcional" : "Optional bonus XP";
      card.append(title, bonus, status);
    } else {
      card.append(title, status);
    }
    const setClosed = (missing = []) => {
      if (coachTitle) {
        status.textContent = spanish ? "Requiere verificación del entrenador." : "Needs coach verification.";
        return;
      }
      const names = missing.map(lane => lane === "strength" ? "Spartan" :
        lane === "honor" ? (spanish ? "Carácter" : "Character") : null).filter(Boolean);
      status.textContent = names.length
        ? (spanish ? `Falta verificar: ${names.join(" y ")}.` : `Needs coach verification: ${names.join(" and ")}.`)
        : (spanish ? "Cerrado hasta verificar las actividades requeridas."
          : "Closed until your required core activities are verified.");
    };
    if (state.open && Number.isFinite(state.closesAt) && state.closesAt > Date.now()) {
      status.textContent = spanish ? "Abierto" : "Open";
      setTimeout(() => setClosed(), state.closesAt - Date.now());
    } else {
      setClosed(Array.isArray(state.pending) ? state.pending : []);
    }
    card.hidden = false;
  } catch {
    // The panel remains hidden if authorization or release state is unavailable.
  }
}
