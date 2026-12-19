import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture } from "./fixture.mjs";
import { normalizeSuite } from "../src/suite.mjs";
import { runSuite } from "../src/browser.mjs";
import { compareReports, renderReport } from "../src/report.mjs";

const input=JSON.parse(await readFile(new URL("suite.json",import.meta.url),"utf8"));
await mkdir("reports",{recursive:true});
const output=await mkdtemp(join("reports","demo-"));
async function capture(name,broken) {
  const server=createServer((req,res)=>res.writeHead(200,{"content-type":"text/html; charset=utf-8"}).end(fixture({broken})));
  await new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(0,"127.0.0.1",resolve);
  });
  try {
    const origin="http://127.0.0.1:"+server.address().port;
    const result=await runSuite(normalizeSuite({...input,origin}),{
      engine:process.env.FOCUS_BROWSER??"chromium",
      channel:process.env.FOCUS_CHANNEL
    });
    const directory=join(output,name);
    await mkdir(directory);
    await writeFile(join(directory,"index.html"),renderReport(result));
    await writeFile(join(directory,"report.json"),JSON.stringify(result,null,2)+"\n");
    return result;
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
}
const good=await capture("working",false);
const bad=await capture("broken",true);
const diff=compareReports(good,bad);
await writeFile(join(output,"comparison.json"),JSON.stringify(diff,null,2)+"\n");
if (!good.pass || diff.regressions!==1 ||
    diff.rows.find(r=>r.transition==="regression")?.id!=="modal-focus") {
  throw new Error("Demo did not produce the expected comparison: "+output);
}
console.log("Verified: the broken build fails only modal-focus. Evidence: "+output);
