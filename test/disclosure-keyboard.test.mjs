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
const focused = selector => ({ selector, field: "focused", equals: true });
const shown = equals => ({ selector: "#context", field: "visible", equals });

function fixture(mode) {
  const trigger = mode === "native"
    ? '<button id="expand" type="button">Show unmodified lines</button>'
    : '<div id="expand" role="button" ' +
      (mode === "enter-only" ? 'tabindex="0"' : "") +
      '>Show unmodified lines</div>';
  return '<!doctype html><html lang="en"><title>Diff disclosure</title>' +
    '<button id="before">Previous hunk</button>' + trigger +
    '<pre id="context" hidden>Unmodified context</pre><button id="after">Next hunk</button>' +
    '<script>const expand = document.getElementById("expand");' +
    'const reveal = () => { document.getElementById("context").hidden = false; };' +
    'expand.onclick = reveal;' +
    (mode === "enter-only" ? 'expand.onkeydown = event => { if (event.key === "Enter") reveal(); };' : '') +
    '</script>';
}

test("keyboard disclosure checks tab reachability and both activation keys separately", async () => {
  const temp = await mkdtemp(join(tmpdir(), "focus-trail-disclose-"));
  const modes = new Set(["native", "click-only", "enter-only"]);
  const server = createServer((req, res) => {
    const mode = req.url.slice(1);
    if (!modes.has(mode)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(fixture(mode));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const input = join(temp, "suite.json");
    const output = join(temp, "report");
    const scenarios = [
      ["native-enter", "native", "Enter"],
      ["native-space", "native", "Space"],
      ["click-only", "click-only", "Enter"],
      ["enter-only-enter", "enter-only", "Enter"],
      ["enter-only-space", "enter-only", "Space"]
    ].map(([id, mode, press]) => ({
      id, path: "/" + mode, steps: [
        { press: "Tab", expect: [focused("#before"), shown(false)] },
        { press: "Tab", expect: [focused("#expand"), shown(false)] },
        { press, expect: [shown(true), focused("#expand")] }
      ]
    }));
    await writeFile(input, JSON.stringify({
      version: 1, origin: "http://127.0.0.1:" + server.address().port, scenarios
    }));
    await assert.rejects(promisify(execFile)(process.execPath, [cli, "run", input, output], { timeout: 25000 }),
      error => error.code === 1);
    const report = JSON.parse(await readFile(join(output, "report.json"), "utf8"));
    assert.deepEqual(report.scenarios.map(({id,pass}) => [id,pass]), [
      ["native-enter",true],["native-space",true],["click-only",false],
      ["enter-only-enter",true],["enter-only-space",false]
    ]);
    assert.ok(report.scenarios[2].steps[1].checks.some(check =>
      check.field === "focused" && check.actual === false));
    assert.ok(report.scenarios[4].steps[2].checks.some(check =>
      check.field === "visible" && check.actual === false));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
