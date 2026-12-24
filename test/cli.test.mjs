import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { fixture } from "../demo/fixture.mjs";
import { normalizeSuite } from "../src/suite.mjs";
import { renderReport } from "../src/report.mjs";

const cli = fileURLToPath(new URL("../bin/focus-trail.mjs",import.meta.url));
const suite = JSON.parse(await readFile(new URL("../demo/suite.json",import.meta.url),"utf8"));
const run = async (...args)=>{
  try {
    const result = await promisify(execFile)(process.execPath,[cli,...args],{timeout:20000});
    return {...result,code:0};
  } catch (error) {
    if(typeof error.code !== "number") throw error;
    return error;
  }
};
async function serve(content) {
  const server=createServer((req,res)=>res.writeHead(200,{"content-type":"text/html; charset=utf-8"}).end(content));
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  return {origin:`http://127.0.0.1:${server.address().port}`,close:()=>new Promise(resolve=>server.close(resolve))};
}

test("rejects remote origins, origin escapes, duplicate IDs and scenarios with no assertion",()=>{
  assert.throws(()=>normalizeSuite({...suite,origin:"https://example.org"}),/loopback/);
  assert.throws(()=>normalizeSuite({...suite,scenarios:[{...suite.scenarios[0],path:"//example.org/"}]}),/stay on/);
  assert.throws(()=>normalizeSuite({...suite,scenarios:[suite.scenarios[0],suite.scenarios[0]]}),/duplicate/);
  assert.throws(()=>normalizeSuite({...suite,scenarios:[{...suite.scenarios[0],steps:[{press:"Tab"}]}]}),/assertion/);
});
test("report output escapes test-controlled strings and sets a restrictive CSP",()=>{
  const payload='<script src="https://example.org/test.js"></script>';
  const report=renderReport({engine:"chromium",pass:false,scenarios:[{id:payload,path:"/",error:payload,steps:[]}]});
  assert.ok(!report.includes(payload));
  assert.match(report,/&lt;script/);
  assert.match(report,/Content-Security-Policy/);
});
test("CLI replays good and broken builds, isolates the modal regression, and compares both ways",async()=>{
  const root=await mkdtemp(join(tmpdir(),"focus-trail-test-"));
  const good=await serve(fixture());
  const bad=await serve(fixture({broken:true}));
  try {
    const one=join(root,"good.json"),two=join(root,"bad.json");
    const goodOut=join(root,"good"),badOut=join(root,"bad");
    await writeFile(one,JSON.stringify({...suite,origin:good.origin}));
    await writeFile(two,JSON.stringify({...suite,origin:bad.origin}));
    let result=await run("run",one,goodOut);
    assert.equal(result.code,0,result.stderr+"\n"+result.stdout);
    assert.match(result.stdout,/PASS modal-focus/);
    result=await run("run",two,badOut);
    assert.equal(result.code,1,result.stderr);
    assert.match(result.stdout,/FAIL modal-focus/);
    assert.match(result.stdout,/PASS notification-level/);
    assert.match(result.stdout,/PASS disclosure-state/);
    const oneReport=join(goodOut,"report.json"),twoReport=join(badOut,"report.json");
    const broken=JSON.parse(await readFile(twoReport));
    assert.equal(broken.scenarios[0].steps.at(-1).checks[0].actual,false);
    assert.match(await readFile(join(badOut,"index.html"),"utf8"),/2 of 3 scenarios passed/);
    const diff=await run("compare",oneReport,twoReport);
    assert.equal(diff.code,1);
    assert.equal(JSON.parse(diff.stdout).rows[0].transition,"regression");
    const reverse=await run("compare",twoReport,oneReport);
    assert.equal(reverse.code,0);
    assert.equal(JSON.parse(reverse.stdout).rows[0].transition,"fixed");
    result=await run("run",one,goodOut);
    assert.equal(result.code,2);
    assert.match(result.stderr,/EEXIST/);
  } finally {await Promise.all([good.close(),bad.close()]);}
});

test("ambiguous selectors and missing checked states cannot pass as false",async()=>{
  const root=await mkdtemp(join(tmpdir(),"focus-trail-invalid-"));
  const server=await serve('<div class="dup"></div><div class="dup"></div><button id="plain">Plain</button>');
  try {
    const input=join(root,"suite.json"),output=join(root,"report");
    const scenarios=[
      {id:"ambiguous",path:"/",steps:[{expect:[{selector:".dup",field:"focused",equals:false}]}]},
      {id:"missing-state",path:"/",steps:[{expect:[{selector:"#plain",field:"checked",equals:false}]}]}
    ];
    await writeFile(input,JSON.stringify({version:1,origin:server.origin,scenarios}));
    assert.equal((await run("run",input,output)).code,1);
    const report=JSON.parse(await readFile(join(output,"report.json")));
    assert.match(report.scenarios[0].steps[0].checks[0].error,/more than one/);
    assert.match(report.scenarios[1].steps[0].checks[0].error,/unavailable/);
  } finally {await server.close();}
});


test("CLI detects missing drop-area outline despite correct input focus", async () => {
  const root = await mkdtemp(join(tmpdir(), "focus-trail-outline-"));
  const html = css => '<!doctype html><style>label{display:block;padding:20px}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}'+css+'</style><label id="drop">Choose file<input id="upload" class="sr-only" type="file"></label>';
  const broken = await serve(html(""));
  const fixed = await serve(html("#drop:focus-within{outline:2px solid #067}"));
  const shadowOnly = await serve(html("#drop:focus-within{box-shadow:0 0 0 2px #067}"));
  try {
    const expectOutline = equals => ({selector:"#drop",field:"outlinePresent",equals});
    for (const [name, server, expected] of [["broken", broken, 1], ["fixed", fixed, 0], ["shadow", shadowOnly, 1]]) {
      const input=join(root,name+".json"), output=join(root,name);
      const steps=[
        {expect:[expectOutline(false)]},
        {press:"Tab",expect:[
          {selector:"#upload",field:"focused",equals:true},
          {selector:"#drop",field:"focusWithin",equals:true},
          expectOutline(true)
        ]}
      ];
      await writeFile(input,JSON.stringify({version:1,origin:server.origin,scenarios:[{id:"import-outline",path:"/",steps}]}));
      const result=await run("run",input,output);
      assert.equal(result.code,expected,result.stderr);
      const report=JSON.parse(await readFile(join(output,"report.json")));
      assert.deepEqual(report.scenarios[0].steps[1].checks.map(x=>x.actual),[true,true,expected===0]);
    }
  } finally {await Promise.all([broken.close(),fixed.close(),shadowOnly.close()]);}
});

test("fill rejects conflicting actions and accepts an empty string", () => {
  const example = (...steps) => ({...suite, scenarios: [{id:"entry", path:"/", steps}]});
  const entry = {fill:{selector:"#field",text:""}, expect:[{selector:"#field",field:"value",equals:""}]};
  assert.throws(()=>normalizeSuite(example({...entry,press:"Enter"})),/choose one action/);
  assert.deepEqual(normalizeSuite(example(entry)).scenarios[0].steps[0],entry);
  assert.throws(()=>normalizeSuite(example({fill:{selector:"#field",text:5},expect:entry.expect})),/expected fill/);
});

test("CLI reports the Enter focus regression even when the new field kept the saved value", async () => {
  const originDir = await mkdtemp(join(tmpdir(), "focus-trail-fill-"));
  const fixtureHtml = remount => '<!doctype html><input id="latitude" type="number" value="0"><output id="saved"></output><button id="next">Next</button><script>document.querySelector("#latitude").addEventListener("keydown", e => {if(e.key !== "Enter")return; const field=e.target; document.querySelector("#saved").textContent=field.value; if('+remount+'){const replacement=field.cloneNode(); replacement.value=field.value; field.replaceWith(replacement);}})</script>';
  const good = await serve(fixtureHtml(false));
  const broken = await serve(fixtureHtml(true));
  const check = (selector,field,equals) => ({selector,field,equals});
  try {
    for (const [name, server, expected] of [["good",good,0], ["broken",broken,1]]) {
      const input=join(originDir,name+".json"), output=join(originDir,name);
      const steps=[
        {fill:{selector:"#latitude",text:"42.5"},expect:[check("#latitude","value","42.5")]},
        {press:"Enter",expect:[check("#saved","text","42.5"),check("#latitude","value","42.5"),check("#latitude","focused",true)]},
        {press:"Tab",expect:[check("#next","focused",true)]}
      ];
      await writeFile(input,JSON.stringify({version:1,origin:server.origin,scenarios:[{id:"site-enter",path:"/",steps}]}));
      const result=await run("run",input,output);
      assert.equal(result.code,expected,result.stderr);
      const report=JSON.parse(await readFile(join(output,"report.json")));
      assert.deepEqual(report.scenarios[0].steps[1].checks.map(x=>x.actual),["42.5","42.5",expected===0]);
      assert.equal(report.scenarios[0].steps.length,expected===0?3:2);
    }
  } finally {await Promise.all([good.close(),broken.close()]);}
});

test("CLI checks async removal plus next, previous and empty-list focus", async () => {
  const directory = await mkdtemp(join(tmpdir(), "focus-trail-removal-"));
  const html = restore => `<!doctype html><label>Site <input id="site-input"></label><ul id="sites"></ul>
<script>
const sites = document.querySelector("#sites");
let rows = ["alpha","bravo","charlie"];
function render() {
  sites.replaceChildren(...rows.map((site, index) => {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.id = site;
    button.textContent = "Remove " + site;
    button.onclick = () => setTimeout(() => {
      rows = rows.filter(item => item !== site);
      render();
      if (${restore}) (sites.querySelectorAll("button")[Math.min(index, rows.length - 1)] ?? document.querySelector("#site-input")).focus();
    }, 800);
    row.append(button);
    return row;
  }));
}
render();
</script>`;
  const broken = await serve(html(false));
  const good = await serve(html(true));
  const check = (selector, field, equals) => ({selector, field, equals});
  const remove = (row, target) => ({
    press: "Enter", withinMs: 2200,
    expect: [check("#" + row, "exists", false), check("#" + target, "focused", true)]
  });
  const steps = [
    ...["site-input","alpha","bravo"].map(id => ({press:"Tab",expect:[check("#"+id,"focused",true)]})),
    remove("bravo","charlie"), remove("charlie","alpha"), remove("alpha","site-input")
  ];
  try {
    for (const [name, server, expected, budget] of [
      ["good", good, 0, true], ["default", good, 1, false], ["broken", broken, 1, true]
    ]) {
      const input = join(directory,name + ".json"), output = join(directory,name);
      const scenarioSteps = budget ? steps : steps.map(({withinMs, ...step}) => step);
      await writeFile(input, JSON.stringify({version:1,origin:server.origin,scenarios:[{id:"remove-row",path:"/",steps:scenarioSteps}]}));
      const result = await run("run",input,output);
      assert.equal(result.code,expected,result.stderr);
      const rows = JSON.parse(await readFile(join(output,"report.json"))).scenarios[0].steps;
      if (name === "good") assert.deepEqual(rows.slice(3).map(row => row.focus), ["button#charlie","button#alpha","input#site-input"]);
      if (name === "default") assert.equal(rows.at(-1).checks[0].actual,true);
      if (name === "broken") {
        assert.deepEqual(rows.at(-1).checks.map(c=>c.actual),[false,false]);
        assert.equal(rows.at(-1).focus,"body");
      }
    }
  } finally {await Promise.all([broken.close(),good.close()]);}
});

test("assertion wait budget requires integer milliseconds and assertions", () => {
  const make = withinMs => ({...suite,scenarios:[{id:"budget",path:"/",steps:[{withinMs,expect:[{selector:"body",field:"exists",equals:true}]}]}]});
  assert.equal(normalizeSuite(make(0)).scenarios[0].steps[0].withinMs,0);
  assert.equal(normalizeSuite(make(5000)).scenarios[0].steps[0].withinMs,5000);
  for (const bad of [-1,5001,0.1,"900",null]) assert.throws(()=>normalizeSuite(make(bad)),/withinMs/);
  assert.throws(()=>normalizeSuite({...make(1000),scenarios:[{id:"budget",path:"/",steps:[{press:"Enter",withinMs:1000}]}]}),/withinMs/);
});


test("CLI separates keyboard focus from the drawn switch and checkbox shadow", async t => {
  const root=await mkdtemp(join(tmpdir(),"focus-trail-shadow-"));
  const html=ring=>`<!doctype html><style>
    label { display: block; padding: 10px; }
    input { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); }
    .indicator { display: inline-block; width: 20px; height: 16px; background: #aaa; }
    ${ring ? "input:focus-visible + .indicator { box-shadow: 0 0 0 3px #067; }" : ""}
  </style>
  <label><input id="switch" type="checkbox" role="switch"><span id="track" class="indicator" aria-hidden="true"></span> Dark mode</label>
  <label><input id="checkbox" type="checkbox"><span id="box" class="indicator" aria-hidden="true"></span> Agree</label>
  <button id="next">Continue</button>`;
  const good=await serve(html(true)), bad=await serve(html(false));
  t.after(()=>Promise.all([good.close(),bad.close()]));
  const check=(selector,field,equals)=>({selector,field,equals});
  const shadow=(selector,equals)=>check(selector,"boxShadowPresent",equals);
  const steps=[
    {expect:[shadow("#track",false),shadow("#box",false)]},
    {press:"Tab",expect:[check("#switch","focused",true),shadow("#track",true),shadow("#box",false)]},
    {press:"Tab",expect:[check("#checkbox","focused",true),shadow("#track",false),shadow("#box",true)]},
    {press:"Tab",expect:[check("#next","focused",true),shadow("#box",false)]}
  ];
  for(const [name,server,expected] of [["good",good,0],["bad",bad,1]]) {
    const input=join(root,name+".json"), output=join(root,name);
    await writeFile(input,JSON.stringify({version:1,origin:server.origin,scenarios:[
      {id:"toggle-shadow",path:"/",steps}
    ]}));
    const result=await run("run",input,output);
    assert.equal(result.code,expected,result.stderr);
    const rows=JSON.parse(await readFile(join(output,"report.json"))).scenarios[0].steps;
    assert.equal(rows.length,expected===0?4:2);
    assert.deepEqual(rows[1].checks.map(x=>x.actual),[true,expected===0,false]);
  }
});
