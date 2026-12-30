# Focus Trail QA

**Catch keyboard regressions before they ship.** Replay a keyboard journey, see precisely where focus and state diverged, and compare two builds with a CI-friendly exit code.

Focus Trail runs a versioned JSON suite against a local app in a fresh Playwright browser context per scenario. It records real keyboard input, verifies what the user can focus or select, and generates an offline HTML report alongside JSON evidence. No hosted service, account, or model API.

![A failing focus assertion in the report](docs/example-failure.png)

## Try it

Requires Node.js 22+.

```sh
npm ci
npx playwright install chromium
npm run demo
```

In another terminal:

```sh
mkdir reports
node bin/focus-trail.mjs run demo/suite.json reports/working
```

Open `reports/working/index.html`. Then stop the demo and run `node demo/server.mjs 4177 --broken`. Repeat with `reports/broken`. The modal scenario fails, while the notification picker and disclosure continue to pass.

```sh
node bin/focus-trail.mjs compare reports/working/report.json reports/broken/report.json
```

For a one-command demo of both builds, use 'npm run demo:proof' after installing the browser. It writes both reports and the comparison under a new folder in 'reports/'.

The comparison identifies newly failing, fixed, and unchanged flows and lists the shared steps whose focus changed. It requires the same scenario definitions and browser, but permits different loopback ports.

## Adopt it

Start from [the demo suite](demo/suite.json). The [JSON Schema](suite.schema.json) is available for editors and CI validation. The runtime additionally checks duplicate IDs and same-origin URLs. Each scenario gets a unique ID, a path on the local test server, and a sequence of steps. Actions are optional setup clicks, keyboard presses, or a fill of a non-password text field; assertions verify one unique CSS target at a time.

```json
{
  "press": "ArrowRight",
  "expect": [
    { "selector": "#quiet", "field": "focused", "equals": true },
    { "selector": "#quiet", "field": "checked", "equals": true }
  ]
}
```

Fields: `exists`, `visible`, `focused`, `focusWithin`, `ariaHiddenFocus`, `outlinePresent`, `boxShadowPresent`, `checked`, `expanded`, normalized `text`, and exact form `value` (not password or file inputs). Missing or ambiguous elements don't pass a negative assertion accidentally; use `exists: false` to assert removal. A failing step ends that scenario without hiding failures in other scenarios.

A count can intentionally match multiple elements: `{"selector":".spinner","field":"visibleCount","equals":0}` checks that no spinner is visibly laid out. It passes for no matches or all hidden matches; use a positive count earlier if the selector should match a spinner before loading settles. This checks layout and CSS visibility, not whether an overlay obscures a match.

Use `roleName` when a control must have a stable accessible name even before
its content loads. For example:

```json
{"selector":"#zoom","field":"roleName","equals":{"role":"button","name":"Enlarge: Trail map"}}
```

This matches the same unique element by Playwright's computed role and exact
accessible name. A named neighbor or an aria-hidden copy cannot pass. Check once
before and again after loading the content; add separate Tab and Enter checks
if it also must be keyboard-operable. This does not test screen-reader speech.

When a visually hidden file input receives focus, also check the visible label:
put `focused: true` on the input and `outlinePresent: true` on its label after Tab.
To rule out a permanent outline, check `outlinePresent: false` before Tab as well.
This checks computed CSS outline style and width, not contrast, clipping, opacity,
or focus rings implemented with borders or shadows.

If a switch or checkbox draws its focus ring as a shadow, check the real
input with `focused: true` and the drawn track or box with
`boxShadowPresent: true`. Compare with the state before Tab and after
leaving the control so a permanent shadow cannot pass. This checks
whether the computed box shadow differs from `none`; it does not measure
contrast or detect a ring hidden by clipping or transparent colors.

To check an Enter-to-save flow with synthetic values, fill the field and
verify both the value and that focus stayed put:

```json
[
  {"fill":{"selector":"#latitude","text":"42.5"}},
  {"press":"Enter","expect":[
    {"selector":"#latitude","field":"value","equals":"42.5"},
    {"selector":"#latitude","field":"focused","equals":true}
  ]}
]
```

Fill uses Playwright's field fill, not per-character typing. Report JSON
embeds the suite, so use fake values, not confidential inputs.

For asynchronous list removal, verify **both** that the old row disappeared
and that the new target has focus. Checking focus alone can pass against the
old DOM before a refresh. Set `withinMs` on a step to bound how long to wait
for all its assertions together (default 450 ms, allowed 0–5000 ms).
This is not a sleep: it can return as soon as the expected state is observed.

```json
{
  "press": "Enter",
  "withinMs": 2200,
  "expect": [
    {"selector":"#removed-item","field":"exists","equals":false},
    {"selector":"#next-action","field":"focused","equals":true}
  ]
}
```

Use separate scenarios or removal steps for the next row, the previous row
when deleting the last visible row, and the input when the list becomes empty.

For keyboard navigation back from a detail page, assert that the detail view
has gone and focus is already on the exact opener **before** the next Tab.
If the opener was removed, separately exercise a named fallback and assert
that the old opener no longer exists. The regression fixture runs both
controls and a broken route that drops focus when the detail view is removed.

- **Run:** 0 if all pass, 1 for a failed scenario, 2 for a configuration or runtime error.
- **Compare:** 0 without newly failing scenarios, 1 with regressions, 2 for incompatible inputs. Keep the **run** gate too if existing failures must fail CI.
- Report destinations must be new directories. The parent directory must exist.
- Set `FOCUS_BROWSER` to `chromium`, `firefox`, or `webkit` after installing that Playwright engine. Chromium channels such as `msedge` use `FOCUS_CHANNEL`.
- Use trusted local test builds and synthetic data. The runner is not a hostile-code sandbox. External HTTP requests and WebSockets are blocked by the runner; apps relying on them need local fixtures. Report files can contain selectors, focus IDs and text assertions; inspect them before uploading.

## Quality and scope

`npm test` runs the actual CLI with working and deliberately broken fixtures. The first release focuses on stable selectors, reproducible runs, and legible failure evidence. It is not WCAG certification and does not test screen readers, nested documents, Shadow DOM, or real mobile input. Planned next: scenario authoring UI, portable evidence bundles, and opt-in local trace capture.

### Keyboard disclosures

Start from a fresh page for each key. Tab to the disclosure, verify its
target is still hidden, press Enter or Space, then check the content is
visible and focus did not fall to the body. The synthetic regression covers
both a click-only div skipped by Tab and a focusable div that handles Enter
but silently ignores Space. A native button passes both paths.

    node --test test/disclosure-keyboard.test.mjs

### Moderation dialogs

Open from the keyboard and assert the named dialog and its first control.
Tab past the last control and check that no background action gains focus;
then exercise Cancel and Escape separately. After confirming a removal,
assert that the old opener is gone and focus moved to the next action or a
focusable empty-state message. The fixture also checks a plain dialog that
leaks focus and a native dialog that forgets the fallback after removal.

    node --test test/moderation-dialog.test.mjs

### Repeated card actions

Check the computed name on each exact button, not just whether both names
appear somewhere on the page. Keep the visible action words in the name and
include the card label, then activate each button by keyboard and verify its
own result. This fixture rejects duplicate or swapped names, a name missing
the visible action words, and correct names wired to the wrong card. The
fixture uses synthetic status text; it does not read or write the clipboard.

    node --test test/preset-copy-names.test.mjs

### Status text without moving focus

For a panel that opens without stealing focus, check that its status region
already exists (with empty text), then trigger the panel and check both the
update and the original focus target:

```json
[
  {"expect":[{"selector":"#status","field":"statusText","equals":""}]},
  {"click":"#device","expect":[
    {"selector":"#status","field":"statusText","equals":"Front door. Breaker 14."},
    {"selector":"#device","field":"focused","equals":true}
  ]}
]
```

`statusText` checks the browser-exposed status role and normalized DOM text.
It does not simulate or verify the timing or exact speech of a screen reader.

### Focus entering collapsed regions

`{"selector":"body","field":"ariaHiddenFocus","equals":false}` fails when
the currently focused element inside the selected scope has an
`aria-hidden="true"` ancestor (including itself). Apply after every Tab and
Shift+Tab through a collapse/expand/re-collapse journey, and pair it with
positive focus assertions for expected controls after expansion. CSS-only
collapse can leave controls reachable by keyboard; use `inert` or `hidden` as
appropriate to remove them from the tab order.

Checks current focus in the top-level DOM only, not all potential future Tab
stops or screen-reader speech; traverse the entire relevant sequence.
Run the isolated regression with `node --test test/aria-hidden-focus.test.mjs`.
