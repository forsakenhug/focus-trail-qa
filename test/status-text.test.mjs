import assert from "node:assert/strict";
import {createServer} from "node:http";
import test from "node:test";
import {runSuite} from "../src/browser.mjs";
import {normalizeSuite} from "../src/suite.mjs";

const expectation = (equals) => ({selector:"#status", field:"statusText", equals});
const summary = "Front door. Breaker 14.";
const config = (origin, modes) => ({version:1,origin,scenarios:modes.map(id => ({
  id, path:"/"+id, steps:[
    {withinMs:0,expect:[expectation("")]},
    {withinMs:0,click:"#device",expect:[expectation(summary),{selector:"#device",field:"focused",equals:true}]}
  ]
}))});

test("statusText checks pre-existing status, text updates and retained focus", async () => {
  const server = createServer((req,res) => {
    const mode = req.url.slice(1);
    const region = '<div id="status" '+(mode==="silent" ? "" : 'role="status"')+
      (mode==="hidden" ? ' aria-hidden="true"' : '')+'></div>';
    res.setHeader("content-type","text/html");
    res.end('<!doctype html><button id="device">Front door</button><section id="panel" tabindex="-1" hidden></section>'
      +(mode==="late" ? "" : region)
      +'<script>device.onclick=()=>{panel.hidden=false;'
      +(mode==="late" ? 'panel.insertAdjacentHTML("afterend", '+JSON.stringify(region)+');' : '')
      +'document.querySelector("#status").textContent='+JSON.stringify(mode==="wrong" ? "Back door." : " Front  door.  Breaker 14. ")+';'
      +(mode==="stolen" ? "panel.focus();" : "")+'};</script>');
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  try {
    const suite=normalizeSuite(config("http://127.0.0.1:"+server.address().port,["fixed","silent","hidden","late","wrong","stolen"]));
    const report=await runSuite(suite,{engine:process.env.FOCUS_BROWSER, channel:process.env.FOCUS_CHANNEL||undefined});
    assert.deepEqual(report.scenarios.map(entry=>entry.steps.map(step=>step.pass)),
      [[true,true],[false],[false],[false],[true,false],[true,false]]);
    assert.equal(report.scenarios[1].steps[0].checks[0].error,"Target is not exposed as a status region.");
    assert.equal(report.scenarios[4].steps[1].checks[0].actual,"Back door.");
    assert.equal(report.scenarios[5].steps[1].checks[1].actual,false);
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
});

test("statusText requires a bounded string", () => {
  for (const equals of [true,{}, "x".repeat(1001)]) {
    const suite=config("http://127.0.0.1:8799",["fixed"]);
    suite.scenarios[0].steps[0].expect=[expectation(equals)];
    assert.throws(()=>normalizeSuite(suite),/invalid expectation value/);
  }
});
