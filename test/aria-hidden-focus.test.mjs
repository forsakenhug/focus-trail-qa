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
const focus = selector => ({ selector, field: "focused", equals: true });
const hiddenFocus = equals => ({ selector: "body", field: "ariaHiddenFocus", equals });

function fixture(mode) {
  const attrs = mode === "inert" ? " inert" : mode === "hidden" ? " hidden" : "";
  return '<!doctype html><html lang="en"><title>Collapsed workout details</title>' +
    '<style>.collapsed { height:0;overflow:hidden; }</style>' +
    '<button id="toggle" aria-expanded="false">Day details</button>' +
    '<div id="details" class="collapsed" aria-hidden="true"' + attrs + '>' +
    '<div aria-hidden="false"><button id="inside">Move exercise</button></div>' +
    '<button id="last">Remove exercise</button></div><button id="after">Next day</button>' +
    '<script>const toggle=document.querySelector("#toggle"), panel=document.querySelector("#details");' +
    'toggle.onclick=()=>{const open=toggle.getAttribute("aria-expanded")==="false";' +
    'toggle.setAttribute("aria-expanded",String(open));panel.setAttribute("aria-hidden",String(!open));' +
    'panel.classList.toggle("collapsed",!open);' +
    (mode === "inert" ? 'panel.inert=!open;' : mode === "hidden" ? 'panel.hidden=!open;' : '') +
    '};</script>';
}

test("actual Tab and Shift+Tab detect focus inside aria-hidden ancestors even when a descendant resets aria-hidden", async () => {
  const temp = await mkdtemp(join(tmpdir(), "focus-trail-aria-hidden-"));
  const server = createServer((req, res) => res.writeHead(200, {"content-type":"text/html"}).end(fixture(req.url.slice(1))));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const steps = [
      {press:"Tab",expect:[focus("#toggle"),hiddenFocus(false)]},
      {press:"Tab",expect:[hiddenFocus(false),focus("#after")]},
      {press:"Shift+Tab",expect:[hiddenFocus(false),focus("#toggle")]},
      {press:"Enter",expect:[hiddenFocus(false)]},
      {press:"Tab",expect:[hiddenFocus(false),focus("#inside")]},
      {press:"Tab",expect:[hiddenFocus(false),focus("#last")]},
      {press:"Shift+Tab",expect:[hiddenFocus(false),focus("#inside")]},
      {press:"Shift+Tab",expect:[hiddenFocus(false),focus("#toggle")]},
      {press:"Enter",expect:[hiddenFocus(false)]},
      {press:"Tab",expect:[hiddenFocus(false),focus("#after")]}
    ];
    const scenarios = ["inert","hidden","broken"].map(mode=>({id:mode,path:"/"+mode,steps}));
    scenarios.push({id:"broken-positive",path:"/broken",steps:[
      {press:"Tab",expect:[hiddenFocus(false)]},
      {press:"Tab",expect:[focus("#inside"),hiddenFocus(true)]},
      {press:"Tab",expect:[focus("#last"),hiddenFocus(true)]},
      {press:"Tab",expect:[focus("#after"),hiddenFocus(false)]},
      {press:"Shift+Tab",expect:[focus("#last"),hiddenFocus(true)]}
    ]});
    const input=join(temp,"suite.json"), output=join(temp,"report");
    await writeFile(input,JSON.stringify({version:1,origin:"http://127.0.0.1:"+server.address().port,scenarios}));
    await assert.rejects(promisify(execFile)(process.execPath,[cli,"run",input,output],{timeout:30000}),error=>error.code===1);
    const report=JSON.parse(await readFile(join(output,"report.json"),"utf8"));
    assert.deepEqual(report.scenarios.map(({id,pass})=>[id,pass]),[
      ["inert",true],["hidden",true],["broken",false],["broken-positive",true]
    ]);
    assert.equal(report.scenarios[2].steps[1].focus,"button#inside");
    assert.ok(report.scenarios[2].steps[1].checks.some(check=>check.field==="ariaHiddenFocus" && check.actual===true));
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
});
