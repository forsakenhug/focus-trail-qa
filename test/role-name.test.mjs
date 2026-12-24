import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { normalizeSuite } from "../src/suite.mjs";
import { runSuite } from "../src/browser.mjs";

const name = "Enlarge: Trail map";
const check = {selector:"#zoom",field:"roleName",equals:{role:"button",name}};
const make = (origin, modes) => ({version:1,origin,scenarios:modes.map(id => ({
  id,path:"/"+id,steps:[
    {withinMs:0,expect:[check]},
    {click:"#load",expect:[check]}
  ]
}))});

test("roleName catches unnamed placeholders, hidden target, and changed loaded label", async () => {
  const server = createServer((req,res) => {
    const mode = req.url.slice(1);
    const attrs = mode === "unnamed" ? "" : ' aria-label="'+name+'"';
    const hidden = mode === "hidden" ? ' aria-hidden="true"' : "";
    const late = mode === "changed" ? 'zoom.setAttribute("aria-label","Trail map")' : "";
    const label = mode === "descendant" ? "" : attrs;
    const initial = mode === "descendant" ? name : "";
    const duplicate = mode === "duplicate" ? '<button id="zoom">Other</button>' : "";
    res.setHeader("content-type","text/html");
    res.end('<!doctype html><html lang="en"><title>Image loading</title>'
      + '<button id="load">Load image</button><button id="zoom"'+label+hidden+'>'+initial+'</button>'
      + '<button aria-label="'+name+'">Other control</button>'+duplicate+'<script>load.onclick=()=>{'
      + 'zoom.innerHTML=\'<img alt="Trail map">\';'
      + (mode === "descendant" ? 'zoom.firstChild.alt="'+name+'";' : '') + late + '};</script>');
  });
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  try {
    const modes = ["stable","descendant","unnamed","hidden","changed","duplicate"];
    const suite = normalizeSuite(make("http://127.0.0.1:"+server.address().port,modes));
    const report = await runSuite(suite,{engine:process.env.FOCUS_BROWSER, channel:process.env.FOCUS_CHANNEL||undefined});
    assert.deepEqual(report.scenarios.map(s=>s.steps.map(step=>step.pass)),[
      [true,true],[true,true],[false],[false],[true,false],[false]
    ]);
    assert.equal(report.scenarios.at(-1).steps[0].checks[0].error,"Selector matched more than one element.");
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
});

test("roleName requires a role and nonempty expected name", () => {
  for(const equals of [{role:"button",name:" "},{name},{role:"button",name,extra:true},true]){
    const suite=make("http://127.0.0.1:8799",["stable"]);
    suite.scenarios[0].steps[0].expect=[{...check,equals}];
    assert.throws(()=>normalizeSuite(suite),/invalid expectation value/);
  }
});
