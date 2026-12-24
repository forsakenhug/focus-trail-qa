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
const focus = selector => ({selector, field:"focused", equals:true});
const text = (selector, equals) => ({selector, field:"text", equals});
const steps = [
  {press:"Tab", expect:[focus("#scene")]},
  {press:"Enter", expect:[focus("#scene"), text("#count", "1")]},
  {press:"Space", expect:[focus("#scene"), text("#count", "1")]},
  {press:"Tab", expect:[focus("#next")]}
];

test("pending actions retain focus, reject duplicate keyboard activation and preserve Tab order", async () => {
  const root = await mkdtemp(join(tmpdir(), "focus-trail-pending-"));
  // The pending response is held deliberately, so no timing race or network request.
  const server = createServer((req, res) => {
    const broken = req.url === "/native";
    res.writeHead(200, {"content-type":"text/html; charset=utf-8"}).end(`<!doctype html>
      <button>Previous</button><button id="scene">Save scene</button>
      <button id="next">Next</button><output id="count">0</output>
      <script>
        const scene = document.querySelector("#scene");
        document.querySelector("button").focus();
        scene.onclick = () => {
          if (scene.getAttribute("aria-disabled") === "true") return;
          document.querySelector("#count").textContent = String(Number(document.querySelector("#count").textContent) + 1);
          ${broken ? "scene.disabled = true; scene.blur()" : 'scene.setAttribute("aria-disabled", "true")'};
        };
      </script>`);
  });
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const input = join(root,"suite.json"), output = join(root,"report");
    const scenarios = ["/aria","/native"].map(path => ({id:path.slice(1), path, steps}));
    await writeFile(input, JSON.stringify({version:1, origin, scenarios}));
    // Spawn asynchronously so the same process can serve the fixtures.
    await assert.rejects(promisify(execFile)(process.execPath, [cli,"run",input,output], {timeout:20000}), error => error.code === 1);
    const report = JSON.parse(await readFile(join(output,"report.json"), "utf8"));
    assert.equal(report.scenarios.find(x => x.id === "aria").pass, true);
    const native = report.scenarios.find(x => x.id === "native");
    assert.equal(native.pass, false);
    assert.equal(native.steps.flatMap(step => step.checks).some(check => check.field === "focused" && check.actual === false), true);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
