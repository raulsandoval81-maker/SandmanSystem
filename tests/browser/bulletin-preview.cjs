// Run after functions/tests/bulletinFamily.cjs on the same fresh local emulator.
// Browser transport and signed-in identity are synthetic. Real callable handlers
// read and write demo-school-bulletin. All other network traffic is blocked.
const { chromium } = require("playwright-core");
const path = require("node:path"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8187");
const use = require("node:module").createRequire(
  path.resolve("functions/package.json"),
);
use("firebase-admin/app").initializeApp({ projectId: "demo-school-bulletin" });
const db = use("firebase-admin/firestore").getFirestore(),
  { bulletin } = use("./lib/modules/parent/bulletin");
(async () => {
  const output = process.env.BULLETIN_PROOF_DIR;
  assert.ok(output);
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    for (const role of ["Parent", "Youth", "Teen", "Adult", "Coach"]) {
      const coach = role === "Coach",
        parent = role === "Parent",
        uid = coach ? "staff" : parent ? "parent" : role + "Account";
      const athlete = (await db.doc("athletes/" + role).get()).data();
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => {
        if (m.type() === "error") console.log(role, m.text().slice(0, 190));
      });
      await page.exposeFunction("localCall", async (name, data) =>
        name === "bulletin"
          ? await bulletin.run({ auth: { uid }, data })
          : { threads: [] },
      );
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url()),
          p = url.pathname;
        let js;
        if (p.endsWith("firebase-auth.js")) js = "export const signOut=()=>{};";
        else if (url.host !== "bulletin.local") return route.abort();
        else if (
          p.endsWith("/firebase-init-para.js") ||
          p.endsWith("/firebase-init.js")
        )
          js =
            "export const db={},auth={},doc=()=>{},onSnapshot=()=>()=>{},functions={},httpsCallable=(_,name)=>async data=>({data:await window.localCall(name,data)}),requireRealUser=async()=>({uid:" +
            JSON.stringify(uid) +
            "}),ensureSignedIn=requireRealUser;";
        else if (p.endsWith("/athlete-dashboard-data.js"))
          js =
            "export const resolveSignedInSelfAthlete=async()=>(" +
            JSON.stringify({ athleteId: role, athlete }) +
            ");";
        else if (p.endsWith("/coach-guard.js"))
          js = "export const requireCoach=async()=>true;";
        if (js)
          return route.fulfill({
            body: js,
            contentType: "application/javascript",
          });
        if (!fs.existsSync("public" + p))
          return route.fulfill({ status: 404, body: "" });
        return route.fulfill({ path: "public" + p });
      });
      await page.addInitScript(() => {
        const night = location.search.includes("night");
        for (const key of [
          "parent-theme",
          "sandman-athlete-theme",
          "coachHubTheme",
        ])
          localStorage.setItem(
            key,
            key === "coachHubTheme"
              ? night
                ? "dark"
                : "light"
              : night
                ? "night"
                : "day",
          );
      });
      const url =
        "http://bulletin.local/" +
        (coach || parent
          ? "communications/" + role.toLowerCase() + "/announcements-feed.html"
          : "athletes/bulletin/announcements.html");
      const before = (
        await db.collection("bulletinReaders/" + uid + "/notices").get()
      ).size;
      for (const width of [390, 1280, 1440, 320]) {
        const mode = width === 320 ? "night" : "day";
        await page.setViewportSize({ width, height: 860 });
        await page.goto(url + "?discipline=wrong&mode=" + mode);
        await page.waitForSelector(".paper").catch(async (e) => {
          console.log(errors, await page.locator("body").innerText());
          throw e;
        });
        await page.waitForSelector("[data-portal-stamp]", {
          state: "attached",
        });
        const state = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.querySelector("#feed").scrollWidth,
          document.querySelector("#feed").clientWidth,
          document.querySelectorAll(".paper").length,
          getComputedStyle(document.querySelector(".paper")).color,
        ]);
        console.log(role, width, state, errors);
        assert.ok(state[0] <= width && state[1] <= state[2] + 1);
        const layout = await page.evaluate(() => {
          const drawer = document.querySelector("[data-portal-drawer]");
          const feed = document.querySelector("#feed").getBoundingClientRect();
          const cards = [...document.querySelectorAll("#feed > .paper")];
          const [first, second, third] = cards.map((card) =>
            card.getBoundingClientRect(),
          );
          return {
            board: feed.width,
            lead: first.width,
            card: second.width,
            paired: second.top === third.top && third.left >= second.right,
            persistent: drawer.hasAttribute("data-persistent"),
            inert: drawer.inert,
            open:
              document
                .querySelector("[data-portal-toggle]")
                .getAttribute("aria-expanded") === "true",
            overlaps: drawer.getBoundingClientRect().right > feed.left,
            colors: cards.map((card) => [
              card.dataset.sport,
              getComputedStyle(card.querySelector(".band")).backgroundColor,
            ]),
          };
        });
        const desktop = width >= 1280;
        console.log(role, width, layout);
        assert.equal(layout.open, false);
        assert.equal(layout.persistent, desktop && coach);
        assert.equal(layout.inert, !(desktop && coach));
        if (desktop && coach) assert.equal(layout.overlaps, false);
        assert.equal(layout.paired, desktop);
        assert.equal(layout.lead, layout.board);
        if (desktop) assert.equal(layout.board, 940);
        assert.equal(layout.card, desktop ? 462 : layout.board);
        for (const [sport, color] of layout.colors) {
          if (["wrestling", "submission-grappling"].includes(sport))
            assert.equal(color, "rgb(96, 165, 250)");
          if (["boxing", "muay-thai"].includes(sport))
            assert.equal(color, "rgb(217, 119, 6)");
        }
        await page.screenshot({
          path: output + "/" + role + "-" + width + ".jpg",
          fullPage: true,
          quality: 80,
        });
      }
      assert.equal(
        (await db.collection("bulletinReaders/" + uid + "/notices").get()).size,
        before,
      );
      await page.locator("[data-notice] button").first().click();
      await page.waitForFunction(() =>
        localStorage.getItem("sandman-read-changed"),
      );
      assert.equal(
        (await db.collection("bulletinReaders/" + uid + "/notices").get()).size,
        before + 1,
      );
      await page.locator(".archive-link").click();
      await page.waitForSelector("main h1", { state: "visible" });
      await page.waitForFunction(() =>
        document.querySelector("main h1")?.textContent.includes("archive"),
      );
      if (coach) {
        await page
          .locator('a[href="/communications/coach/broadcast.html"]')
          .last()
          .click();
        await page.selectOption("#bc-category", "Practice Update");
        await page.selectOption("#bc-scope", "discipline");
        await page.selectOption("#bc-discipline", "boxing");
        await page.selectOption("#bc-journey", "path2legend");
        await page.fill("#bc-message", "Local check");
        await page.waitForFunction(() =>
          document
            .querySelector("#bc-preview")
            .textContent.includes("Path to Legend"),
        );
        assert.ok(
          (
            await db
              .collection("paraAnnouncements")
              .where("message", "==", "Local check")
              .get()
          ).empty,
        );
        await page.screenshot({
          path: output + "/console.jpg",
          fullPage: true,
        });
        await page.click("#bc-post");
        await page.waitForSelector("#bc-feed >> text=Local check");
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
