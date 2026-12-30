import { chromium, firefox, webkit } from "playwright";
import { setTimeout as delay } from "node:timers/promises";

const engines = { chromium, firefox, webkit };
async function observe(page, expectations) {
  const checks = await page.evaluate(items => items.map(({selector,field,equals}) => {
    const nodes = document.querySelectorAll(selector);
    const node = nodes[0];
    const active = document.activeElement;
    let actual = null;
    let error = null;
    if (field === "visibleCount") actual = Array.from(nodes).filter(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible").length;
    else if (nodes.length > 1) error = "Selector matched more than one element.";
    else if (field === "exists") actual = Boolean(node);
    else if (!node) error = "Element not found. Use exists=false to assert removal.";
    else if (field === "visible") actual = node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
    else if (field === "focused") actual = node === active;
    else if (field === "focusWithin") actual = node.contains(active);
    else if (field === "ariaHiddenFocus") actual = node.contains(active) && Boolean(active?.closest('[aria-hidden="true" i]'));
    else if (field === "outlinePresent") {
      const style = getComputedStyle(node);
      actual = style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
    } else if (field === "boxShadowPresent") {
      actual = getComputedStyle(node).boxShadow !== "none";
    } else if (field === "checked") {
      const state = node.getAttribute("aria-checked");
      if (node.matches('input[type="radio"],input[type="checkbox"]')) actual = node.checked;
      else if (state === "true" || state === "false") actual = state === "true";
      else error = "Checked state unavailable.";
    } else if (field === "expanded") {
      const state = node.getAttribute("aria-expanded");
      if (state === "true" || state === "false") actual = state === "true";
      else error = "Expanded state unavailable.";
    } else if (field === "value") {
      if (node.matches('input:not([type="password"]):not([type="file"]), textarea, select')) actual = node.value.slice(0,1001);
      else error = "Form value unavailable.";
    } else if ((field === "text" || field === "statusText")) actual = node.textContent.replace(/\s+/g," ").trim().slice(0,1001);
    return {selector, field, expected: equals, actual, pass: !error && actual === equals, ...(error ? {error} : {})};
  }), expectations);
  for (const check of checks) {
    if (check.error) continue;
    if (check.field === "statusText") {
      const exposed = await page.locator(check.selector).and(page.getByRole("status")).count();
      if (exposed !== 1) {
        check.pass = false;
        check.error = "Target is not exposed as a status region.";
      }
      continue;
    }
    if (check.field !== "roleName") continue;
    const {role, name} = check.expected;
    const target = page.locator(check.selector);
    const matches = await target.and(page.getByRole(role, {name, exact:true})).count();
    check.pass = matches === 1 && await target.count() === 1;
    if (check.pass) check.actual = check.expected;
    else if (matches > 1) check.error = "Selector matched more than one element.";
  }
  return checks;
}

function focusLabel(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    return el ? (el.localName + (el.id ? "#" + el.id : "")).slice(0,120) : "(none)";
  });
}

export async function runSuite(suite, {engine = "chromium", channel} = {}) {
  if (!Object.hasOwn(engines, engine)) throw new Error("Unknown browser engine: " + engine);
  if (channel && engine !== "chromium") throw new Error("Browser channel only applies to Chromium.");
  const browser = await engines[engine].launch(channel ? {channel} : {});
  try {
    const scenarios = [];
    for (const scenario of suite.scenarios) {
      const context = await browser.newContext({ serviceWorkers:"block" });
      try {
        await context.route("**/*", route => new URL(route.request().url()).origin === suite.origin ? route.continue() : route.abort());
        await context.routeWebSocket("**/*", socket => socket.close());
        const page = await context.newPage();
        const result = {id:scenario.id, path:scenario.path, steps:[], pass:false};
        scenarios.push(result);
        try {
          const response = await page.goto(suite.origin + scenario.path, {waitUntil:"domcontentloaded",timeout:8000});
          if (!response?.ok() || new URL(page.url()).origin !== suite.origin) throw new Error("Initial page did not load successfully.");
          for (const [index, step] of scenario.steps.entries()) {
            const row = {index:index+1, action:step.press ? "Press "+step.press : step.click ? "Click "+step.click : step.fill ? "Fill "+step.fill.selector : "Check", checks:[], focus:null, pass:false};
            result.steps.push(row);
            try {
              if (step.press) await page.keyboard.press(step.press);
              if (step.click) await page.locator(step.click).click({timeout:2000});
              if (step.fill) await page.locator(step.fill.selector).and(page.locator('input:not([type="password"]):not([type="file"]), textarea')).fill(step.fill.text,{timeout:2000});
              const end = performance.now() + (step.withinMs ?? 450);
              do {
                row.checks = await observe(page,step.expect);
                if (row.checks.every(c => c.pass || c.error?.startsWith("Selector matched")) || performance.now() >= end) break;
                await delay(30);
              } while (true);
              row.focus = await focusLabel(page);
              row.pass = row.checks.every(c => c.pass) && new URL(page.url()).origin === suite.origin;
            } catch (err) {
              row.error = String(err.message).slice(0,500);
            }
            // Later actions could obscure which step first caused the regression.
            if (!row.pass) break;
          }
          result.pass = result.steps.length === scenario.steps.length && result.steps.every(s => s.pass);
        } catch (err) {
          result.error = String(err.message).slice(0,500);
        }
      } finally {
        await context.close();
      }
    }
    return {version:1, engine, channel:channel ?? null, suite, scenarios, pass:scenarios.every(s => s.pass)};
  } finally {
    await browser.close();
  }
}
