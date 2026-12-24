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
const focused = selector => ({selector, field:"focused", equals:true});
const exists = (selector, equals) => ({selector, field:"exists", equals});

function fixture(mode) {
  return `<!doctype html><html lang="en"><title>Return focus fixture</title>
    <button id="discard">Discard</button><button id="opener">Open record</button>
    <button id="next">Next record</button><section id="detail" hidden>
      <button id="back">Back</button>
    </section><script>
      const find = id => document.getElementById(id);
      find("opener").onclick = () => {
        find("detail").hidden = false;
        find("back").focus();
      };
      find("back").onclick = () => {
        find("detail").remove();
        ${mode === "replacement" ? 'find("opener").remove(); find("replacement").focus();' :
          mode === "opener" ? 'find("opener").focus();' : ""}
      };
    </script>${mode === "replacement" ? '<button id="replacement">Record no longer available</button>' : ""}`;
}

test("returning by keyboard restores the opener or its fallback, not the first field", async () => {
  const root = await mkdtemp(join(tmpdir(), "focus-trail-return-"));
  const modes = ["opener", "replacement", "broken"];
  const server = createServer((req, res) => {
    const mode = req.url.slice(1);
    if (!modes.includes(mode)) return res.writeHead(404).end();
    res.writeHead(200, {"content-type":"text/html; charset=utf-8"}).end(fixture(mode));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const input = join(root, "suite.json"), output = join(root, "report");
    const scenarios = modes.map(id => ({id, path:`/${id}`, steps:[
      {press:"Tab", expect:[focused("#discard")]},
      {press:"Tab", expect:[focused("#opener")]},
      {press:"Enter", expect:[focused("#back")]},
      {press:"Enter", expect:[exists("#detail", false), exists("#opener", id !== "replacement"),
        focused(id === "replacement" ? "#replacement" : "#opener")]},
      ...(id === "opener" ? [{press:"Tab", expect:[focused("#next")]}] : [])
    ]}));
    await writeFile(input, JSON.stringify({version:1, origin, scenarios}));
    await assert.rejects(promisify(execFile)(process.execPath, [cli, "run", input, output], {timeout:20000}),
      error => error.code === 1);
    const report = JSON.parse(await readFile(join(output, "report.json"), "utf8"));
    assert.deepEqual(report.scenarios.map(({id,pass}) => [id,pass]),
      [["opener",true],["replacement",true],["broken",false]]);
    const failed = report.scenarios[2].steps.at(-1).checks;
    assert.ok(failed.some(check => check.field === "focused" && check.actual === false));
    assert.ok(failed.some(check => check.field === "exists" && check.actual === false));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
