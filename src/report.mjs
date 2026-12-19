const html = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const json = value => html(JSON.stringify(value));
const badge = pass => '<span class="badge '+(pass?'good':'bad')+'">'+(pass?'PASS':'FAIL')+'</span>';
export function renderReport(report) {
  const count = report.scenarios.filter(s=>s.pass).length;
  const cards = report.scenarios.map(s=>`<section><h2>${html(s.id)} ${badge(s.pass)}</h2><p><code>${html(s.path)}</code></p>
    ${s.error ? '<p class="error">'+html(s.error)+'</p>' : ""}${s.steps.map(t=>`<article>
      <h3>${t.index}. ${html(t.action)} ${badge(t.pass)}</h3>
      <p>Focus: <code>${html(t.focus ?? "not captured")}</code></p>
      ${t.error ? '<p class="error">'+html(t.error)+'</p>':""}
      ${t.checks.length ? `<div class="scroll" tabindex="0" role="region" aria-label="Step assertions"><table><thead><tr><th scope="col">Target</th><th scope="col">Check</th><th scope="col">Expected</th><th scope="col">Observed</th><th scope="col">Result</th></tr></thead>
      <tbody>${t.checks.map(c=>`<tr><td><code>${html(c.selector)}</code></td><td>${html(c.field)}</td><td>${json(c.expected)}</td><td>${c.error?html(c.error):json(c.actual)}</td><td>${badge(c.pass)}</td></tr>`).join("")}</tbody></table></div>`:""}
      </article>`).join("")}</section>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>Focus Trail • Keyboard QA report</title>
  <style>
  :root{font:16px/1.55 system-ui;color:#172d29;background:#f4f8f4}
  body{margin:0}main{max-width:62rem;margin:auto;padding:2rem clamp(1rem,4vw,3rem)}
  header{border-top:.45rem solid #21795e;padding:1.4rem 0 1rem}h1{font-size:clamp(2rem,5vw,3.2rem);margin:.3rem 0}
  h2,h3{overflow-wrap:anywhere}section{margin:1.5rem 0;background:white;border:1px solid #ccded3;border-radius:1rem;padding:1.15rem}
  article{border-block-start:1px solid #d8e4dc;margin-top:1rem;padding:.4rem 0}
  .badge{display:inline-block;padding:.12rem .5rem;border-radius:1rem;font:700 .75rem/1.6 system-ui;vertical-align:middle}
  .good{color:#12553a;background:#d9f4e6}.bad,.error{color:#862124;background:#fff0ee}
  .scroll{overflow:auto}table{border-collapse:collapse;width:100%;text-align:left}td,th{padding:.45rem .55rem;border-bottom:1px solid #e0eae4}
  code{overflow-wrap:anywhere}footer{color:#35594e}
  </style></head><body><main><header><span>KEYBOARD REGRESSION REPORT</span><h1>Focus Trail</h1>
  <p>${count} of ${report.scenarios.length} scenarios passed on ${html(report.channel??report.engine)}. ${badge(report.pass)}</p></header>
  ${cards}<footer>Generated locally. This report is not an accessibility certification.</footer></main></body></html>`;
}

export function compareReports(before, after) {
  if (before?.version !== 1 || after?.version !== 1 || !Array.isArray(before.scenarios) || !Array.isArray(after.scenarios)) {
    throw new Error("Expected two Focus Trail version 1 reports.");
  }
  if (JSON.stringify(before.suite?.scenarios) !== JSON.stringify(after.suite?.scenarios) ||
      before.engine !== after.engine || before.channel !== after.channel) {
    throw new Error("Compare the same scenario definitions and browser; origins may differ.");
  }
  if (before.scenarios.length !== after.scenarios.length || before.scenarios.length === 0) throw new Error("Scenario results do not align.");
  const rows = before.scenarios.map((old,i)=>{
    const now = after.scenarios[i];
    if (old.id !== now.id || typeof old.pass !== "boolean" || typeof now.pass !== "boolean" ||
        !Array.isArray(old.steps) || !Array.isArray(now.steps)) throw new Error("Scenario results do not align.");
    const comparable = Math.min(old.steps.length,now.steps.length);
    const changedFocus = [];
    for(let j=0;j<comparable;j++) {
      if (old.steps[j].focus !== now.steps[j].focus) changedFocus.push(j+1);
    }
    return {id:old.id, transition: old.pass
      ? now.pass ? "stable-pass" : "regression"
      : now.pass ? "fixed" : "still-failing", changedFocus};
  });
  return {rows, regressions:rows.filter(r=>r.transition==="regression").length};
}
