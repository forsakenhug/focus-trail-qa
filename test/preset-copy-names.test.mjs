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
const presets = ["Telegram", "Mastodon"];
const modes = ["working", "title-only", "swapped", "missing-visible-label", "wrong-action"];
const check = (selector, field, equals) => ({selector, field, equals});

function fixture(mode) {
  const buttons = presets.map((preset, index) => {
    const name = mode === "title-only" ? "" : mode === "missing-visible-label" ? "Copy " + preset :
      "Copy MD for " + presets[mode === "swapped" ? 1 - index : index];
    return '<article><h2>' + preset + '</h2><button id="preset-' + index + '" data-preset="' +
      preset + '" title="Preset: ' + preset + '"' + (name ? ' aria-label="' + name + '"' : '') +
      '>Copy MD</button></article>';
  }).join("");
  return '<!doctype html><html lang="en"><title>Badge gallery fixture</title>' + buttons +
    '<p id="status" role="status"></p><script>for (const button of document.querySelectorAll("button")) {' +
    'button.addEventListener("click", () => { document.getElementById("status").textContent = ' +
    '"Copied " + ' + (mode === "wrong-action" ? '"Telegram"' : 'button.dataset.preset') + '; }); }</script>';
}

test("copy controls have the right per-card name without changing text or target", async () => {
  const root = await mkdtemp(join(tmpdir(), "focus-trail-copy-presets-"));
  const server = createServer((req, res) => {
    const mode = req.url.slice(1);
    if (!modes.includes(mode)) return res.writeHead(404).end();
    res.writeHead(200, {"content-type":"text/html; charset=utf-8"}).end(fixture(mode));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const input = join(root, "suite.json"), output = join(root, "report");
    const scenarios = modes.map(id => ({id, path:"/" + id, steps:presets.flatMap((preset, i) => {
      const selector = "#preset-" + i;
      return [
        {press:"Tab", expect:[check(selector,"focused",true), check(selector,"text","Copy MD"),
          check(selector,"roleName",{role:"button",name:"Copy MD for " + preset})]},
        {press:"Enter", expect:[check("#status","text","Copied " + preset), check(selector,"focused",true)]}
      ];
    })}));
    await writeFile(input, JSON.stringify({version:1, origin:"http://127.0.0.1:" + server.address().port, scenarios}));
    await assert.rejects(promisify(execFile)(process.execPath,[cli,"run",input,output],{timeout:25000}),
      error => error.code === 1);
    const report = JSON.parse(await readFile(join(output,"report.json"),"utf8"));
    assert.deepEqual(report.scenarios.map(({id,pass})=>[id,pass]), modes.map(id=>[id,id==="working"]));
    for (const scenario of report.scenarios.slice(1,4)) {
      assert.ok(scenario.steps[0].checks.some(check=>check.field==="roleName" && check.pass===false));
    }
    assert.ok(report.scenarios[4].steps[3].checks.some(check=>check.field==="text" && check.actual==="Copied Telegram"));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
