#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { normalizeSuite } from "../src/suite.mjs";
import { compareReports, renderReport } from "../src/report.mjs";

const [verb, first, second, ...extra] = process.argv.slice(2);
const readJson = async path => JSON.parse(await readFile(path,"utf8"));
try {
  if (!first || !second || extra.length || !["run","compare"].includes(verb)) {
    throw new Error("Usage: focus-trail run <suite.json> <new-report-directory> | focus-trail compare <baseline.json> <candidate.json>");
  }
  if (verb === "run") {
    const suite = normalizeSuite(await readJson(first));
    const {runSuite} = await import("../src/browser.mjs");
    const report = await runSuite(suite,{engine:process.env.FOCUS_BROWSER??"chromium",channel:process.env.FOCUS_CHANNEL});
    await mkdir(second); // refuse to overwrite a report directory
    await writeFile(join(second,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});
    await writeFile(join(second,"index.html"),renderReport(report),{flag:"wx"});
    console.log(report.scenarios.map(s=>(s.pass?"PASS ":"FAIL ")+s.id).join("\n"));
    console.log("Report: "+join(second,"index.html"));
    process.exitCode = report.pass ? 0 : 1;
  } else {
    const result = compareReports(await readJson(first),await readJson(second));
    console.log(JSON.stringify(result,null,2));
    process.exitCode = result.regressions ? 1 : 0;
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 2;
}
