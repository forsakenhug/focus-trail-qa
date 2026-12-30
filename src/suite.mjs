const keys = new Set(["Tab","Shift+Tab","Enter","Space","Escape","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End","PageUp","PageDown"]);
const fields = new Set(["exists", "visible", "visibleCount", "focused", "focusWithin", "ariaHiddenFocus", "outlinePresent", "boxShadowPresent", "checked", "expanded", "text", "value", "roleName", "statusText"]);
const names = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}$/;
const object = v => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const nonempty = v => typeof v === "string" && v.trim().length > 0;
const exact = (obj, allowed) => Object.keys(obj).every(k => allowed.includes(k));
const validate = (condition, label) => { if (!condition) throw new TypeError(label); };
const boundedArray = (value, min, max) => Array.isArray(value) && value.length >= min && value.length <= max;

export function normalizeSuite(value) {
  validate(object(value) && exact(value, ["version", "origin", "scenarios"]), "Expected version, origin and scenarios");
  validate(value.version === 1, "Suite version must be 1");
  let origin;
  try { origin = new URL(value.origin); } catch { throw new TypeError("Invalid suite origin"); }
  validate(["http:", "https:"].includes(origin.protocol) && ["127.0.0.1","localhost","[::1]"].includes(origin.hostname)
    && value.origin === origin.origin, "Origin must be an exact loopback HTTP(S) origin");
  validate(boundedArray(value.scenarios, 1, 30), "Suite must contain 1–30 scenarios");
  const ids = new Set();
  const scenarios = value.scenarios.map((s, i) => {
    validate(object(s) && exact(s, ["id", "path", "steps"]) && typeof s.id === "string" && names.test(s.id) && !ids.has(s.id), "Invalid or duplicate scenario ID at #" + (i + 1));
    ids.add(s.id);
    validate(typeof s.path === "string" && s.path.startsWith("/") && new URL(s.path, origin).origin === origin.origin, s.id + ": path must stay on the suite origin");
    validate(boundedArray(s.steps, 1, 100), s.id + ": expected 1–100 steps");
    let checks = 0;
    const steps = s.steps.map((t, j) => {
      const label = s.id + " step " + (j + 1);
      validate(object(t) && exact(t, ["press", "click", "fill", "withinMs", "expect"]), label + ": unsupported step");
      const {press, click, fill} = t;
      validate([press, click, fill].filter(action => action !== undefined).length <= 1, label + ": choose one action");
      validate(press === undefined || keys.has(press), label + ": unsupported key");
      validate(click === undefined || nonempty(click), label + ": expected a CSS selector");
      validate(fill === undefined || (object(fill) && exact(fill, ["selector", "text"]) && nonempty(fill.selector)
        && typeof fill.text === "string" && fill.text.length <= 1000), label + ": expected fill selector and text");
      const expectations = t.expect ?? [];
      validate(boundedArray(expectations, 0, 20) && (press || click || fill || expectations.length), label + ": empty or invalid step");
      const {withinMs} = t;
      validate(withinMs === undefined || (Number.isInteger(withinMs) && withinMs >= 0 && withinMs <= 5000
        && expectations.length > 0), label + ": withinMs requires assertions and an integer from 0 to 5000");
      checks += expectations.length;
      expectations.forEach(e => {
        validate(object(e) && exact(e, ["selector", "field", "equals"]) && nonempty(e.selector) && fields.has(e.field), label + ": invalid expectation");
        const expected = e.equals;
        const valid = e.field === "roleName"
          ? object(expected) && exact(expected, ["role", "name"]) && typeof expected.role === "string"
            && /^[a-z][a-z0-9]{0,49}$/.test(expected.role) && nonempty(expected.name) && expected.name.length <= 1000
          : (e.field === "text" || e.field === "value" || e.field === "statusText")
            ? typeof expected === "string" && expected.length <= 1000
            : e.field === "visibleCount"
              ? Number.isSafeInteger(expected) && expected >= 0
              : typeof expected === "boolean";
        validate(valid, label + ": invalid expectation value");
      });
      return { ...(press ? {press} : {}), ...(click ? {click} : {}), ...(fill ? {fill} : {}), ...(withinMs === undefined ? {} : {withinMs}), expect: expectations };
    });
    validate(checks > 0, s.id + ": at least one explicit assertion is required");
    return {id: s.id, path: s.path, steps};
  });
  return {version: 1, origin: origin.origin, scenarios};
}
