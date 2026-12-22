import { adultQuest, isAdult } from "/assets/js/adult-quest.js";
import { readAuthorizedAthleteProfile } from "/assets/js/athlete-profile-read.js";
import {
  functions,
  httpsCallable
} from "/assets/js/firebase-init.js";
import {
  normalizeDisciplineId as normalizeDiscipline
} from "/assets/js/discipline-policy.js";

const container =
  document.getElementById("canonicalSkills");

const lane = document.getElementById("skillsLane");
const preview = document.getElementById("latestSkill");
function showPreview(text) { if (preview) preview.textContent = text; }

const getAthleteSkillsSummaryCall =
  httpsCallable(
    functions,
    "getAthleteSkillsSummary"
  );

if (container && lane) {
  const params =
    new URLSearchParams(window.location.search);

  const athleteId =
    String(params.get("id") || "").trim();

  const STATE_LABELS = Object.freeze({
    LEARNED: "Learned",
    APPLIED: "Applied",
    MASTERED: "Mastered",
    REFINED: "Refined",
  });

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function resolveActiveDiscipline(athlete) {
    const disciplineIds = Array.from(
      new Set(
        [
          ...(Array.isArray(athlete.disciplineIds)
            ? athlete.disciplineIds
            : []),

          ...Object.keys(athlete.disciplines || {}),

          athlete.activeDiscipline,
          athlete.primaryDiscipline,
          athlete.discipline,
          athlete.art,
          athlete.sport
        ]
          .map(normalizeDiscipline)
          .filter(Boolean)
      )
    );

    const requestedDiscipline =
      normalizeDiscipline(
        params.get("discipline") ||
        localStorage.getItem(
          `sandman_active_discipline_${athleteId}`
        ) ||
        ""
      );

    const preferredDiscipline =
      normalizeDiscipline(
        athlete.activeDiscipline ||
        athlete.primaryDiscipline ||
        athlete.discipline ||
        athlete.art ||
        athlete.sport ||
        ""
      );

    if (disciplineIds.length === 1) {
      return disciplineIds[0];
    }

    if (
      requestedDiscipline &&
      disciplineIds.includes(requestedDiscipline)
    ) {
      return requestedDiscipline;
    }

    if (
      preferredDiscipline &&
      disciplineIds.includes(preferredDiscipline)
    ) {
      return preferredDiscipline;
    }

    return disciplineIds[0] || "wrestling";
  }

  async function renderSkills() {
    lane.hidden = true;

    if (!athleteId) {
      return;
    }

    try {
      const athlete = await readAuthorizedAthleteProfile(athleteId);
      if (!athlete) return;

      const adult = isAdult(athlete);
      const activeDiscipline = adult
        ? adultQuest(athlete, params.get("discipline") || localStorage.getItem("sandman_active_discipline_" + athleteId)).discipline
        : resolveActiveDiscipline(athlete);

      if (
        !(adult ? ["mma"] : ["wrestling", "boxing", "muay-thai"]).includes(
          activeDiscipline
        )
      ) {
        return;
      }

      lane.hidden = false;

      const result =
        await getAthleteSkillsSummaryCall({
          athleteId,
          discipline: activeDiscipline
        });

      const skills =
        Array.isArray(result.data?.skills)
          ? result.data.skills
          : [];

      const latest = skills.filter(skill => STATE_LABELS[skill?.state] &&
        typeof skill.assessedAt === "string" && Number.isFinite(Date.parse(skill.assessedAt)))
        .sort((a,b) => Date.parse(b.assessedAt) - Date.parse(a.assessedAt))[0];
      showPreview(latest ? `${latest.name || latest.familyId} · ${STATE_LABELS[latest.state]}` :
        skills.length ? "No dated assessment yet" : "No skills recorded yet");
      if (!skills.length) {
        container.innerHTML =
          '<p class="muted">No skills recorded yet.</p>';
        return;
      }

      container.innerHTML = skills
        .map((skill) => {
          const state =
            String(skill.state || "")
              .trim()
              .toUpperCase();

          if (!STATE_LABELS[state]) {
            return "";
          }

          return `
            <div class="athlete-skill-row">
              <span class="athlete-skill-name">
                ${esc(
                  skill.name ||
                  skill.familyId ||
                  ""
                )}
              </span>
              <span class="athlete-skill-state">
                ${STATE_LABELS[state]}
              </span>
            </div>
          `;
        })
        .join("");
    } catch (error) {
      console.error(
        "[path2legend-skills] load failed",
        error
      );

      lane.hidden = false;

      container.innerHTML =
        '<p class="muted">Skills are unavailable right now.</p>';
      showPreview("Skills unavailable");
    }
  }

  renderSkills();
}
