import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { promisify } from "node:util";

const cli = fileURLToPath(new URL("../bin/focus-trail.mjs", import.meta.url));
const check = (id, field, equals = true) => ({ selector: "#" + id, field, equals });

function fixture(mode, last) {
  const tag = mode === "no-trap" ? "div" : "dialog";
  return '<!doctype html><html lang="en"><title>Moderation fixture</title>' +
    '<article id="row"><button id="open">Review first item</button></article>' +
    '<' + tag + ' id="review" aria-labelledby="heading"' + (tag === "div" ? ' role="dialog" hidden' : '') + '>' +
    '<h1 id="heading">Review item</h1><button id="cancel" autofocus>Cancel</button>' +
    '<button id="confirm">Confirm</button></' + tag + '>' +
    (last ? '<p hidden tabindex="-1" id="empty">No items to review</p>' : '<button id="next">Review next item</button>') +
    '<script>const el = id => document.getElementById(id); const review = el("review");' +
    'el("open").onclick = () => {' +
    (tag === "div" ? 'review.hidden = false; el("cancel").focus();' : 'review.showModal();') + '};' +
    'el("cancel").onclick = () => review.close();' +
    'el("confirm").onclick = () => { review.close(); el("row").remove();' +
    (last ? 'el("empty").hidden = false;' : '') +
    (mode !== "no-fallback" ? 'el("' + (last ? "empty" : "next") + '").focus();' : '') + '};</script>';
}

test("moderation dialog keeps focus inside and restores it after cancel or row removal", async () => {
  const root = await mkdtemp(join(tmpdir(), "focus-trail-moderation-"));
  const cases = [
    ["cancel", "native", false, "Enter", true],
    ["escape", "native", false, "Escape", true],
    ["remaining", "native", false, "Confirm", true],
    ["empty", "native", true, "Confirm", true],
    ["no-trap", "no-trap", false, "Enter", false],
    ["no-fallback", "no-fallback", true, "Confirm", false]
  ];
  const server = createServer((req, res) => {
    const entry = cases.find(([id]) => req.url === "/" + id);
    if (!entry) return res.writeHead(404).end();
    res.writeHead(200, {"content-type":"text/html; charset=utf-8"}).end(fixture(entry[1], entry[2]));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const input = join(root, "suite.json"), output = join(root, "report");
    const scenarios = cases.map(([id, mode, last, action]) => ({
      id, path: "/" + id, steps: [
        {press:"Tab", expect:[check("open", "focused")]},
        {press:"Enter", expect:[check("review", "roleName", {role:"dialog",name:"Review item"}), check("cancel", "focused")]},
        {press:"Tab", expect:[check("confirm", "focused")]},
        {press:"Tab", expect:[check("next", "focused", false)]},
        {press:"Shift+Tab", expect:[check("confirm", "focused")]},
        ...(action === "Confirm" ? [
          {press:"Enter", expect:[check("review","visible",false), check("open","exists",false), check(last ? "empty" : "next","focused")]}
        ] : [
          {press:"Shift+Tab", expect:[check("cancel","focused")]},
          {press:action, expect:[check("review","visible",false), check("open","focused")]}
        ])
      ]
    }));
    // Keep an explicit outside control in every case so absence cannot satisfy the focus assertion.
    for (const scenario of scenarios) {
      if (scenario.id === "empty" || scenario.id === "no-fallback") {
        scenario.steps[3].expect = [check("open", "focused", false)];
      }
    }
    await writeFile(input, JSON.stringify({version:1, origin:"http://127.0.0.1:" + server.address().port, scenarios}));
    await assert.rejects(promisify(execFile)(process.execPath, [cli, "run", input, output], {timeout:25000}),
      error => error.code === 1);
    const report = JSON.parse(await readFile(join(output, "report.json"), "utf8"));
    assert.deepEqual(report.scenarios.map(({id, pass}) => [id, pass]), cases.map(c => [c[0], c[4]]));
    assert.ok(report.scenarios[4].steps[3].checks.some(c => c.field === "focused" && c.actual === true));
    assert.ok(report.scenarios[5].steps.at(-1).checks.some(c => c.field === "focused" && c.actual === false));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
