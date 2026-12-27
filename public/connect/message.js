import {
  db,
  collection,
  addDoc,
  serverTimestamp,
  ensureSignedIn
} from "/assets/js/firebase-init.js";

const form =
  document.getElementById("messageForm");

const submitBtn =
  document.getElementById("submitBtn");

const statusEl =
  document.getElementById("formStatus");

const languageInput =
  document.getElementById("preferredLanguage");

const localManagement =
  new URLSearchParams(window.location.search).get("location") === "santa-ynez-valley";
if (localManagement) {
  document.getElementById("messageRoutingEn").textContent =
    "Your message goes to Santa Ynez Valley Management.";
  document.getElementById("messageRoutingEs").textContent =
    "Tu mensaje llega a la gerencia del Valle de Santa Ynez.";
}

function clean(value) {
  return String(value || "").trim();
}

function currentLanguage() {
  return document.documentElement.lang === "es"
    ? "es"
    : "en";
}

function setStatus(message, type = "") {
  if (!statusEl) return;

  statusEl.textContent = message;

  statusEl.classList.remove(
    "is-error",
    "is-success"
  );

  if (type === "error") {
    statusEl.classList.add("is-error");
  }

  if (type === "success") {
    statusEl.classList.add("is-success");
  }
}

function syncLanguage() {
  if (languageInput) {
    languageInput.value =
      currentLanguage();
  }
}

syncLanguage();

const languageObserver =
  new MutationObserver(
    syncLanguage
  );

languageObserver.observe(
  document.documentElement,
  {
    attributes: true,
    attributeFilter: ["lang"]
  }
);

form?.addEventListener(
  "submit",
  async (event) => {
    event.preventDefault();

    if (!form.reportValidity()) {
      setStatus(
        currentLanguage() === "es"
          ? "Completa los campos requeridos."
          : "Please complete the required fields.",
        "error"
      );

      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
    }

    setStatus(
      currentLanguage() === "es"
        ? "Enviando tu mensaje..."
        : "Sending your message..."
    );

    try {
      await ensureSignedIn();

      const payload = {
        organization: "sandman-system",
        pipeline: "general-messaging",
        source: "public-message-page",

        status: "NEW",
        messageStatus: "NEW",

        contactName: clean(
          form.contactName?.value
        ),

        email: clean(
          form.email?.value
        ).toLowerCase(),

        phone: clean(
          form.phone?.value
        ),

        topic: clean(
          form.messageTopic?.value
        ),

        passType: clean(
          form.passType?.value
        ),

        message: clean(
          form.message?.value
        ),

        contactConsent: Boolean(
          form.contactConsent?.checked
        ),

        language:
          currentLanguage(),

        pagePath:
          window.location.pathname,

        // Use the existing public general_messages rules contract.
        routingStage: localManagement ? "MANAGEMENT_TRIAGE" : "ADMIN_REVIEW",
        nextRoutingStage: localManagement ? "COACH_ASSIGNED" : "MANAGEMENT_TRIAGE",
        routingPolicy: localManagement ? "LOCAL_TO_LOCATION_MANAGER" : "ADMIN_TO_ORGANIZATION_LOCATION_MANAGER",
        requiredManagerLevel: "LOCATION_MANAGER",
        assignmentStatus: localManagement ? "PENDING_MANAGEMENT" : "UNASSIGNED",
        preferredOrganization: "sandman-academy",
        preferredLocation: localManagement ? "santa-ynez-valley" : "not-sure",
        organizationId: localManagement ? "sandman-academy" : null,
        organizationName: localManagement ? "Sandman Academy of Combat & Fitness" : "",
        academyId: localManagement ? "sandman-academy" : null,
        academyName: localManagement ? "Sandman Academy of Combat & Fitness" : "",
        locationId: localManagement ? "santa-ynez-valley" : null,
        locationName: localManagement ? "Santa Ynez Valley" : "",

        assignedAdminUid:
          null,

        assignedManagerUid:
          null,

        assignedCoachUid:
          null,

        respondedByUid:
          null,

        respondedByRole:
          null,

        respondedAt:
          null,

        closedByUid:
          null,

        closedAt:
          null,

        escalated:
          false,

        escalationReason:
          "",

        coachNotes:
          "",

        managementNotes:
          "",

        createdAt:
          serverTimestamp(),

        updatedAt:
          serverTimestamp()
      };

      const result = await addDoc(
        collection(
          db,
          "general_messages"
        ),
        payload
      );

      sessionStorage.setItem(
        "sandmanGeneralMessageId",
        result.id
      );

      form.reset();
      syncLanguage();

      setStatus(
        currentLanguage() === "es"
          ? (localManagement ? "Mensaje recibido por la gerencia del Valle de Santa Ynez." : "Mensaje recibido por la Administración de Sandman.")
          : (localManagement ? "Message received by Santa Ynez Valley Management." : "Message received by Sandman Administration."),
        "success"
      );
    } catch (error) {
      console.error(
        "[general-message] submission failed:",
        error
      );

      setStatus(
        currentLanguage() === "es"
          ? "No pudimos enviar tu mensaje. Inténtalo de nuevo."
          : "We could not send your message. Please try again.",
        "error"
      );
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
      }
    }
  }
);
