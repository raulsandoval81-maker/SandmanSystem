/**
 * Sandman Combat shared component loader.
 *
 * Loads HTML fragments declared with:
 *
 *   <div data-component="/components/navigation.html"></div>
 *
 * After all components load, it dispatches:
 *
 *   components:loaded
 */

document.addEventListener("DOMContentLoaded", async () => {
  const componentTargets = document.querySelectorAll("[data-component]");

  for (const target of componentTargets) {
    const componentPath = target.getAttribute("data-component");

    if (!componentPath) continue;

    try {
      const response = await fetch(componentPath);

      if (!response.ok) {
        throw new Error(
          `Unable to load ${componentPath}: ${response.status}`
        );
      }

      target.innerHTML = await response.text();

      // Only the existing active public academy has a direct local route.
      // Other pages retain the shared Administration contact.
      if (componentPath === "/components/footer.html" &&
          /^\/locations\/santa-ynez-valley(?:\/|$)/.test(window.location.pathname)) {
        const contact = target.querySelector("[data-footer-contact]");
        const email = target.querySelector("[data-footer-email]");
        const destination = "/connect/message.html?location=santa-ynez-valley";
        if (contact) {
          contact.href = destination;
          contact.setAttribute("aria-label", "Contact Local Management");
          contact.setAttribute("title", "Contact Local Management");
          // Older cached footer fragments may still have both translated text labels.
          const en = contact.querySelector('[data-lang-block="en"]');
          const es = contact.querySelector('[data-lang-block="es"]');
          if (en) en.textContent = "Contact Local Management";
          if (es) es.textContent = "Contactar a Gerencia Local";
        }
        if (email) email.href = destination;
      }

      /*
       * Tell navigation, language, and theme scripts that
       * a shared component has been inserted into the page.
       */
      document.dispatchEvent(
        new CustomEvent("sandman:component-loaded", {
          detail: {
            path: componentPath,
            target
          }
        })
      );
    } catch (error) {
      console.error(error);
    }
  }

  document.dispatchEvent(
    new CustomEvent("sandman:components-ready")
  );
});