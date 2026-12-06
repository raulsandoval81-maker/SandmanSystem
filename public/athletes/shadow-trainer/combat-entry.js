import { auth, verifyShadowSelf } from "./auth-context.js";
import { athleteShadowHref, resolveAthleteShadowRoute } from "/assets/js/athlete-shadow-route.js";

const container = document.getElementById("assignedShadowLauncher");
const link = container?.querySelector("a");
async function showAssignedLaunch() {
  if (!container || !link) return;
  const {user, verified} = await verifyShadowSelf();
  const search = new URLSearchParams(window.location.search);
  // Existing Combat pages show one athlete. Do not attach the signed-in athlete's
  // trainer to a page explicitly showing someone else's record.
  if (!user || auth.currentUser?.uid !== user.uid || !verified?.athleteId ||
      search.get("id") !== verified.athleteId) return;
  const route = resolveAthleteShadowRoute(verified, container.dataset.discipline);
  if (container.dataset.journey && route?.journey !== container.dataset.journey) return;
  const href = athleteShadowHref(route);
  if (!href) return;
  link.href = href;
  container.hidden = false;
}
showAssignedLaunch().catch(() => {}); // Keep the optional entry hidden when access cannot be verified.
