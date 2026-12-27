#!/usr/bin/env node
/*
walk.cjs <flow.json> [--out dir] [--playwright dir] [--sizes phone,desktop] [--delay ms] [--allow-writes]

flow.json:
{
  "url": "http://localhost:3000/pricing",
  "storageState": "auth.json",            // optional, a signed-in session
  "steps": [
    { "shot": "start", "primary": "text=Buy now" },   // primary: is it on the first screen?
    { "click": "role=button[name=\"Continue\"]" },
    { "fill": ["#name", "Ada"] },
    { "press": "Escape" },
    { "wait": "[data-testid=list]" },                 // a selector, or milliseconds
    { "goto": "http://localhost:3000/settings" }
  ]
}
Selectors are Playwright selectors; the first visible match is used.
Writes <out>/<size>-<shot>.png and <out>/report.json.
*/
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : args[at + 1];
};
const flowFile = args[0];
if (!flowFile || flowFile.startsWith("--")) {
  console.error("usage: walk.cjs <flow.json> [--out dir] [--playwright dir] [--sizes a,b] [--delay ms] [--allow-writes]");
  process.exit(2);
}

function loadPlaywright() {
  const roots = [option("playwright"), process.cwd()].filter(Boolean).map((root) => path.resolve(root));
  for (const name of ["playwright", "@playwright/test"]) {
    for (const root of roots) {
      try {
        return require(require.resolve(name, { paths: [root] }));
      } catch {}
    }
  }
  console.error("Playwright not found. Pass --playwright <project dir>, or in a scratch dir: npm i playwright && npx playwright install chromium webkit");
  process.exit(2);
}

const { chromium, webkit, devices } = loadPlaywright();
const SIZES = {
  narrow: [chromium, { viewport: { width: 320, height: 640 }, hasTouch: true }],
  phone: [webkit, devices["iPhone 13"]],
  mid: [chromium, { viewport: { width: 880, height: 800 } }],
  desktop: [chromium, { viewport: { width: 1280, height: 860 } }],
};

const flow = JSON.parse(fs.readFileSync(flowFile, "utf8"));
const out = path.resolve(option("out", "walk"));
const delay = Number(option("delay", 0));
const allowWrites = args.includes("--allow-writes");
const isLocal = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
fs.mkdirSync(out, { recursive: true });

async function measure(page, primary) {
  const metrics = await page.evaluate(() => {
    const targets = [...document.querySelectorAll("a[href],button,input,select,textarea,[role=button]")]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ el, box }) => box.width > 1 && box.height > 1 && getComputedStyle(el).visibility !== "hidden");
    const name = ({ el, box }) =>
      `${(el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 30)} ${Math.round(box.width)}x${Math.round(box.height)}`;
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      pageHeight: document.documentElement.scrollHeight,
      font: getComputedStyle(document.body).fontFamily.split(",")[0],
      under24px: targets.filter(({ box }) => Math.round(box.width) < 24 || Math.round(box.height) < 24).map(name),
      under44px: targets.filter(({ box }) => Math.round(box.width) < 44 || Math.round(box.height) < 44).length,
    };
  });
  if (primary) {
    const box = await page.locator(primary).filter({ visible: true }).first().boundingBox({ timeout: 3000 }).catch(() => null);
    const height = page.viewportSize().height;
    metrics.primary = box ? { top: Math.round(box.y), viewport: height, onFirstScreen: box.y >= 0 && box.y + box.height <= height } : "not found";
  }
  return metrics;
}

async function walk(size) {
  const [engine, settings] = SIZES[size];
  const browser = await engine.launch();
  const context = await browser.newContext({ ...settings, ...(flow.storageState ? { storageState: flow.storageState } : {}) });
  const page = await context.newPage();
  const result = { shots: {}, errors: [], blockedWrites: [] };
  page.on("pageerror", (error) => result.errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && result.errors.push(message.text().slice(0, 200)));
  page.on("response", (response) => response.status() >= 400 && result.errors.push(`${response.status()} ${response.url()}`));

  await context.route("**/*", async (route) => {
    const request = route.request();
    if (!allowWrites && !["GET", "HEAD", "OPTIONS"].includes(request.method()) && !isLocal(request.url())) {
      result.blockedWrites.push(`${request.method()} ${request.url()}`);
      return route.abort();
    }
    if (delay && ["fetch", "xhr"].includes(request.resourceType())) await new Promise((done) => setTimeout(done, delay));
    return route.continue();
  });

  const settle = () => page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  const target = (selector) => page.locator(selector).filter({ visible: true }).first();

  try {
    await page.goto(flow.url, { timeout: 45000 });
    await settle();
    for (const [index, step] of (flow.steps || []).entries()) {
      result.step = index;
      if (step.click) await target(step.click).click({ timeout: 10000 });
      if (step.fill) await target(step.fill[0]).fill(step.fill[1], { timeout: 10000 });
      if (step.press) await page.keyboard.press(step.press);
      if (step.goto) await page.goto(step.goto, { timeout: 45000 });
      if (typeof step.wait === "number") await page.waitForTimeout(step.wait);
      else if (step.wait) await target(step.wait).waitFor({ timeout: 20000 });
      if (step.shot) {
        await settle();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(out, `${size}-${step.shot}.png`) });
        result.shots[step.shot] = await measure(page, step.primary);
      }
    }
    delete result.step;
  } catch (error) {
    result.failed = error.message.split("\n")[0];
    await page.screenshot({ path: path.join(out, `${size}-failed.png`) }).catch(() => {});
  }
  result.errors = [...new Set(result.errors)].filter((error) => !(result.blockedWrites.length && error.includes("net::ERR_FAILED")));
  await browser.close();
  return result;
}

(async () => {
  const report = {};
  for (const size of option("sizes", Object.keys(SIZES).join(",")).split(",")) {
    if (!SIZES[size]) throw new Error(`unknown size "${size}"; use ${Object.keys(SIZES).join(", ")}`);
    report[size] = await walk(size).catch((error) => ({ failed: error.message.split("\n")[0] }));
  }
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(Object.values(report).some((size) => size.failed) ? 1 : 0);
})();
