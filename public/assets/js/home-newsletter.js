import {
  db,
  collection,
  addDoc,
  serverTimestamp,
  ensureSignedIn
} from "/assets/js/firebase-init.js";

const form = document.getElementById("homeNewsletterForm");
const emailInput = document.getElementById("homeNewsletterEmail");
const consentInput = document.getElementById("homeNewsletterConsent");
const submitButton = document.getElementById("homeNewsletterSubmit");
const statusElement = document.getElementById("homeNewsletterStatus");
const firstNameInput = document.getElementById("homeNewsletterFirstName");
const cityInput = document.getElementById("homeNewsletterCity");
const allowedProfileInterests = new Set(["combat", "academy", "fitness"]);
const legacyInterests = ["combat", "fitness", "community-events", "promotions"];

function readProfile() {
  const boxes = Array.from(form?.querySelectorAll?.('input[name="homeNewsletterInterest"]') || []);
  // Older cached national forms can still submit previously selected interests.
  // New national forms have optional profile fields but no interest controls.
  const hasProfile = Boolean(firstNameInput || cityInput || boxes.length);
  return {
    hasProfile,
    firstName: String(firstNameInput?.value || "").trim().slice(0, 80),
    city: String(cityInput?.value || "").trim().slice(0, 120),
    interests: boxes.length
      ? [...new Set(boxes.filter(box => box.checked && allowedProfileInterests.has(box.value)).map(box => box.value))]
      : hasProfile ? [] : [...legacyInterests]
  };
}

function language() {
  return document.documentElement.lang === "es" ? "es" : "en";
}

let activeStatus;
document.addEventListener("sandman:language-changed", () => {
  if (activeStatus && statusElement) statusElement.textContent = activeStatus[language()];
});

function setStatus(en, es, type = "") {
  if (!statusElement) return;

  activeStatus = { en, es };
  statusElement.textContent = activeStatus[language()];
  statusElement.classList.remove("is-success", "is-error");

  if (type) {
    statusElement.classList.add(`is-${type}`);
  }
}


function resolveLocation() {
  const path = window.location.pathname;

  const locations = {
    "/locations/santa-ynez-valley/": {
      locationId: "santa-ynez-valley",
      locationName: "Santa Ynez Valley"
    },

    "/locations/lompoc/": {
      locationId: "lompoc",
      locationName: "Lompoc"
    },

    "/locations/elk-grove/": {
      locationId: "elk-grove",
      locationName: "Elk Grove"
    }
  };

  for (const [prefix, location] of Object.entries(locations)) {
    if (path.startsWith(prefix)) {
      return location;
    }
  }

  return {
    locationId: null,
    locationName: null
  };
}


form?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = String(emailInput?.value || "")
    .trim()
    .toLowerCase();

  // Validate email directly instead of relying on the form-level
  // reportValidity() path. This gives the visitor a precise message.
  if (!email || !emailInput?.checkValidity()) {
    setStatus(
      "Enter a valid email address.",
      "Ingresa un correo electrónico válido.",
      "error"
    );

    emailInput?.focus();
    return;
  }

  if (!consentInput?.checked) {
    setStatus(
      "Please agree to receive updates to continue.",
      "Acepta recibir actualizaciones para continuar.",
      "error"
    );

    consentInput?.focus();
    return;
  }

  submitButton.disabled = true;

  setStatus(
    "Saving your subscription...",
      "Guardando tu suscripción..."
  );

  try {
    await ensureSignedIn();

    const location = resolveLocation();
    const profile = readProfile();

    const result = await addDoc(
      collection(db, "newsletter_subscribers"),
      {
        email,
        organization: "sandman-academy",
        source: "public-homepage",
        status: "ACTIVE",
        interests: profile.interests,
        ...(profile.firstName ? { firstName: profile.firstName } : {}),
        ...(profile.city ? { city: profile.city } : {}),
        language: language(),
        consent: Boolean(consentInput?.checked),
        pagePath: window.location.pathname,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }
    );

    sessionStorage.setItem(
      "sandmanNewsletterSubscriberId",
      result.id
    );


    /*
     * The current Firestore contract allows direct
     * Management routing for Santa Ynez Valley and
     * Elk Grove.
     *
     * Root/national and Lompoc currently enter
     * Admin Review until their direct routing rule
     * is explicitly activated.
     */
    const directManagementLocations = new Set([
      "santa-ynez-valley",
      "elk-grove"
    ]);

    const directToManagement =
      directManagementLocations.has(
        location.locationId
      );

    const preferredLocation =
      location.locationId || "not-sure";

    const organizationId =
      directToManagement
        ? "sandman-academy"
        : null;

    const organizationName =
      directToManagement
        ? "Sandman Academy of Combat & Fitness"
        : "";

    const academyId =
      directToManagement
        ? "sandman-academy"
        : null;

    const academyName =
      directToManagement
        ? "Sandman Academy of Combat & Fitness"
        : "";

    const locationId =
      directToManagement
        ? location.locationId
        : null;

    const locationName =
      directToManagement
        ? (
            location.locationId === "elk-grove"
              ? "Elk Grove, California"
              : "Santa Ynez Valley"
          )
        : "";

    await addDoc(
      collection(db, "general_messages"),
      {
        organization: "sandman-system",
        pipeline: "general-messaging",
        source: "public-message-page",

        status: "NEW",
        messageStatus: "NEW",

        routingStage: directToManagement
          ? "MANAGEMENT_TRIAGE"
          : "ADMIN_REVIEW",

        nextRoutingStage: directToManagement
          ? "COACH_ASSIGNED"
          : "MANAGEMENT_TRIAGE",

        routingPolicy: directToManagement
          ? "LOCAL_TO_LOCATION_MANAGER"
          : "ADMIN_TO_ORGANIZATION_LOCATION_MANAGER",

        requiredManagerLevel:
          "LOCATION_MANAGER",

        assignmentStatus: directToManagement
          ? "PENDING_MANAGEMENT"
          : "UNASSIGNED",

        contactName:
          profile.firstName || "Stay Connected Subscriber",

        email,
        phone: "",

        topic: "stay-connected",

        message:
          [
            "Homepage Stay Connected subscription",
            profile.city ? "City: " + profile.city : "",
            profile.hasProfile && profile.interests.length ? "Interests: " + profile.interests.join(", ") : ""
          ].filter(Boolean).join("\n"),

        preferredOrganization:
          "sandman-academy",

        preferredLocation,

        contactConsent: true,
        language: language(),
        pagePath: window.location.pathname,

        organizationId,
        organizationName,

        academyId,
        academyName,

        locationId,
        locationName,

        assignedAdminUid: null,
        assignedManagerUid: null,
        assignedCoachUid: null,

        respondedByUid: null,
        respondedByRole: null,
        respondedAt: null,

        closedByUid: null,
        closedAt: null,

        escalated: false,
        escalationReason: "",

        coachNotes: "",
        managementNotes: "",

        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }
    );


    form.reset();

    setStatus(
      "You’re subscribed. We’ll keep you updated.",
      "Listo. Te mantendremos informado.",
      "success"
    );

  } catch (error) {
    console.error(
      "[home-newsletter] subscription failed:",
      error
    );

    setStatus(
      "We could not save your email. Please try again.",
      "No pudimos guardar tu correo. Inténtalo de nuevo.",
      "error"
    );

  } finally {
    submitButton.disabled = false;
  }
});
