import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { runSuite } from "../src/browser.mjs";
import { normalizeSuite } from "../src/suite.mjs";

const scenario = (id, equals = 0) => ({id, path:"/" + id, steps:[
  {withinMs:0, expect:[{selector:".spinner", field:"visibleCount", equals}]}
]});

test("visibleCount catches a visible later match and accepts all hidden or absent", async () => {
  const spinner = visibility => "<p class='spinner' " + visibility + ">Loading</p>";
  const fixtures = {
    mixed: spinner("hidden") + spinner(""),
    allHidden: spinner("hidden") + spinner("style='visibility:hidden'"),
    none: "",
    twoVisible: spinner("") + spinner("")
  };
  const server = createServer((req,res)=>{
    res.writeHead(200, {"content-type":"text/html; charset=utf-8"})
      .end("<!doctype html><title>Loading fixture</title>" + fixtures[req.url.slice(1)]);
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  try {
    const suite = normalizeSuite({version:1, origin:"http://127.0.0.1:" + server.address().port,
      scenarios:[scenario("mixed"),scenario("allHidden"),scenario("none"),scenario("twoVisible",2)]});
    const report = await runSuite(suite,{engine:process.env.FOCUS_BROWSER, channel:process.env.FOCUS_CHANNEL});
    assert.deepEqual(report.scenarios.map(s=>[s.pass,s.steps[0].checks[0].actual]),
      [[false,1],[true,0],[true,0],[true,2]]);
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
});

test("visibleCount expects a nonnegative integer, not a boolean or number string", () => {
  for (const equals of [-1, 0.5, false, "0"]) {
    assert.throws(()=>normalizeSuite({version:1,origin:"http://127.0.0.1:8000",
      scenarios:[scenario("invalid",equals)]}), /invalid expectation value/);
  }
});
