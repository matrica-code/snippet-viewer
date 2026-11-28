# snippet-extractor

The **producer** side of snippet-viewer. It harvests `// extract-code <name>`
markers out of source files into a `snippets.json` keyed `name@filename.ext` —
exactly the format the [`<snippet-viewer>`](../README.md) web component renders.

Parses with [Tree-sitter](https://tree-sitter.github.io/), so it works across
**JS / TS / TSX, Java, C / C++ / Arduino and XML** (more grammars can be
registered — see [Developing the extractor](#developing-the-extractor)).

## Markers

```ts
// extract-code <name>       // export the node that follows, keyed as <name>@<file>
// extract-code end <name>   // (optional) explicitly end snippet <name> here
// extract-code ignore       // strip the following node from every snippet it lives in
// extract-code ignore a, b  // strip it only from snippets a and b
// extract-code ignore start // strip everything up to the matching `ignore end`
// extract-code ignore end   //   ...(both accept the same `a, b` scope list)
// extract-code spotlight start [a, b] // emphasize lines up to the matching
// extract-code spotlight end   [a, b] //   `spotlight end` (see Spotlight)
// extract-code spotlight start:<spot> [a, b] // the same block, as the named
// extract-code spotlight end:<spot>   [a, b] //   spotlight <spot> (see Named spotlights)
```

`end`, `ignore` and `spotlight` are directives, so they can't be used as snippet
names.

Between JSX elements a line comment is text, so write an `ignore` or `spotlight`
directive there as a JSX comment, `{/* extract-code spotlight start:title */}`.

Reusing one `<name>` on several markers in a file is **additive** — the pieces
concatenate into a single snippet. See [Additive snippets](#additive-snippets).

If the marked node is an `import`, the **whole file** is emitted.

### XML (pom.xml and friends)

`.xml`, `.xsd`, `.xsl` and `.xslt` files take the same directives written as XML
comments. A marker captures the element that follows it, with its children:

```xml
<!-- extract-code deps -->
<dependencies>
  <!-- extract-code junit -->        <!-- nested marker: its own snippet; deps still gets the whole block -->
  <dependency>
    <groupId>junit</groupId>
    <artifactId>junit</artifactId>
  </dependency>
  <!-- extract-code ignore -->       <!-- stripped from deps -->
  <dependency>
    <groupId>com.example.internal</groupId>
    <artifactId>private-lib</artifactId>
  </dependency>
</dependencies>

<!-- extract-code coords -->         <!-- loose sibling elements: group with a terminator -->
<groupId>com.example</groupId>
<artifactId>widget</artifactId>
<version>1.0.0</version>
<!-- extract-code end coords -->
```

XML has no import, so it has no whole-file trigger. A marker before the root
element captures the root element (everything except the `<?xml ?>` prolog).

### Extent of a snippet

By default a marker captures the **whole syntax node** that follows it — a
class (with its decorators/annotations), a method, a field, a statement. When
several markers stack on the annotations of one declaration, each captures its
own piece, and a marker on the declaration itself captures the declaration:

```java
// extract-code policy      // -> just this annotation
@ListenerPolicy(Policy.NO_CALLBACK)

// extract-code service      // -> the whole class below
public class AutosaveService { /* ... */ }
```

To group a **run of loose statements** the AST wouldn't bundle on its own, close
it with a terminator. Everything from the marker up to `extract-code end <name>`
is captured; without a terminator the whole-node default applies:

```java
// extract-code data-storage
service.set("org.group", "key", "value");
String val = service.get("org.group", "key");
// extract-code end data-storage
```

### Additive snippets

A `<name>` used on more than one marker in the same file doesn't overwrite —
every marker contributes a **segment**, and they concatenate in source order into
one snippet. This is for the pieces that legitimately live apart: an include, a
macro, and the code that uses them, each in its own region of the file.

```c
// extract-code wifi-connect
#include <WiFi.h>
#include <WiFiClient.h>
// extract-code end wifi-connect
#include <stdio.h>          // not marked -> not in the snippet

// extract-code wifi-connect
#define WIFI_SSID "my-network"
#define WIFI_PASS "hunter2"
// extract-code end wifi-connect

static int retries = 0;     // not marked -> not in the snippet

// extract-code wifi-connect
void connectWifi() {
  WiFi.begin(WIFI_SSID, WIFI_PASS);
}
```

`wifi-connect@Sketch.ino` becomes:

```c
#include <WiFi.h>
#include <WiFiClient.h>

#define WIFI_SSID "my-network"
#define WIFI_PASS "hunter2"

void connectWifi() {
  WiFi.begin(WIFI_SSID, WIFI_PASS);
}
```

No file reorganization and no fake tutorial-only source — the file keeps its real
structure and the snippet reads as one contiguous example.

Details worth knowing:

- Segments join with a **blank line** between them, since they come from
  discontiguous regions.
- Each segment follows the normal extent rules: the whole node by default, or up
  to `extract-code end <name>` to group a run of loose lines. A terminator binds
  to the nearest preceding segment of that name, so each segment can have its
  own — as above, where the two `#include`s and the two `#define`s are grouped.
- Each segment re-indents to column 0 independently, so a segment lifted from
  inside a class or function body isn't left with stray leading whitespace.
- **Whole-file mode is off for additive names.** A single marker on an
  `import`/`#include` still emits the entire file (unchanged); once a name has
  two or more markers, an include segment contributes just the include — the
  hand-composed segments are the point.
- `ignore` (both forms) still applies within each segment.

### Reusing one class across several snippets

`ignore` scoping lets one source class back several snippets that each expose a
different part — no need to duplicate the class:

```java
// extract-code overview
// extract-code detail
public class ExampleClass {
    public void basic() { /* shown in both */ }

    // extract-code ignore overview   // hidden from `overview`, kept in `detail`
    public void advanced() { /* ... */ }
}
```

An `ignore` with no names strips from **every** enclosing snippet (the original
behavior). Marker directives themselves never appear in rendered output.

### Ignoring a run of loose lines

`ignore` on its own removes the **one node** that follows it. When what you want
gone isn't a single node — a preamble of option parsing, some setup boilerplate
in the middle of a function — bracket it with `ignore start` / `ignore end`.
This is the ignore-side counterpart of the `extract-code end <name>` terminator:

```c
// extract-code arduino-s1
int main(int argc, char *argv[]) {
  // extract-code ignore start arduino-s1
  int console = 0;
  signed char c;
  while ((c = getopt(argc, argv, "hc:")) != -1) { /* ... */ }
  srand(time(NULL));
  // extract-code ignore end arduino-s1

  run();
  return 0;
}
```

`arduino-s1` yields just:

```c
int main(int argc, char *argv[]) {
  run();
  return 0;
}
```

Both ends take the same optional scope list as plain `ignore` — omit it to strip
from every enclosing snippet, list names to strip only from those:

```java
// extract-code ignore start lite, mobile
// ...
// extract-code ignore end lite, mobile
```

Details worth knowing:

- Blocks **nest**. An `ignore end` closes the nearest unclosed `ignore start`
  with the same scope list, falling back to the nearest unclosed one — so the
  scope list doubles as a pairing label when blocks overlap.
- An **unterminated** `ignore start` strips to end of file and logs a warning:
  hiding too much is visible to you, whereas leaking what you meant to hide is
  not. An `ignore end` with nothing open is skipped with a warning.
- Because `start` and `end` are the block keywords, a snippet literally named
  `start` or `end` can't be used as a scope name in the one-line
  `extract-code ignore <names>` form.

### Spotlight

To emphasize part of a snippet without cutting the rest, bracket it with
`spotlight start` / `spotlight end`. The viewer draws spotlit lines normally and
dims everything else, so the reader keeps the context:

```java
// extract-code wiring
// extract-code scheduling
public class AutosaveService {

    // extract-code spotlight start wiring
    private final DocumentStore store;
    // extract-code spotlight end wiring
    private final ScheduledExecutorService timer = /* ... */;

    // extract-code spotlight start wiring
    public AutosaveService(DocumentStore store) {
        this.store = store;
    }
    // extract-code spotlight end wiring

    public void start(Duration every) {
        // extract-code spotlight start scheduling
        timer.scheduleAtFixedRate(this::save, /* ... */);
        // extract-code spotlight end scheduling
    }
}
```

`wiring` spotlights the field and the constructor; `scheduling`, from the same
class, spotlights the timer call.

- The scope list works as it does for `ignore`: no names spotlights the block in
  every snippet that contains it; `spotlight start a, b` only in `a` and `b`.
  Close a scoped block with the same list.
- A snippet can have any number of spotlight blocks, across additive segments
  too.
- Spotlight ranges are worked out after ignores, re-indenting and segment joins,
  so they always land on the right output lines.
- An unterminated `spotlight start` runs to the end of the file, with a warning.
  A `spotlight end` with no open start, or a bare `spotlight` with neither
  `start` nor `end`, is warned about and skipped.

A page can override or switch off a snippet's spotlight with the viewer's
`spotlight` attribute.

#### Named spotlights

`spotlight start:<spot>` / `spotlight end:<spot>` give a block its own name.
One snippet can then carry several spotlights, and the page picks which to
light: the same code, with the light in a different place each time.

```ts
// extract-code dispenser
export class Dispenser {
  // extract-code spotlight start:get-state
  getState(): DispenserState {
    return this.state;
  }
  // extract-code spotlight end:get-state

  // extract-code spotlight start:set-power
  setPower(on: boolean): void {
    this.state = { ...this.state, on };
  }
  // extract-code spotlight end:set-power

  // extract-code spotlight start:pour
  pour(ml: number): void {
    this.valve.open(ml);
  }
  // extract-code spotlight end:pour
}
```

That is one snippet, `dispenser@Dispenser.ts`, with three named spotlights:

```json
{
  "dispenser@Dispenser.ts": {
    "code": "export class Dispenser {\n  getState(): DispenserState {\n    return this.state;\n  }\n\n  setPower(on: boolean): void {\n    this.state = { ...this.state, on };\n  }\n\n  pour(ml: number): void {\n    this.valve.open(ml);\n  }\n}",
    "lines": [[2, 1], [4, 3], [8, 1], [10, 3], [14, 1], [16, 3], [20, 1]],
    "spotlights": {
      "get-state": [[2, 4]],
      "set-power": [[6, 8]],
      "pour": [[10, 12]]
    }
  }
}
```

A viewer lights one or several by name: `spotlight="get-state"`,
`spotlight="get-state, set-power"`.

- The name is the text between the colon and the next space. The list after it
  is still the snippet filter: `spotlight start:pour` applies in every snippet
  that contains the block, `spotlight start:pour a, b` only in `a` and `b`.
- `end:<spot>` closes the open `start:<spot>` of the same name, so named
  spotlights may overlap or nest. A bare `spotlight end` only ever closes an
  unnamed block.
- Reusing a name on several blocks is additive: one spotlight with several
  ranges, across additive segments too.
- Named blocks go to `spotlights` only. `spotlight` holds the unnamed blocks, and
  is what a viewer shows when it names none.
- Any non-empty name is accepted, `start`, `end`, `ignore` and `spotlight`
  included: the colon already says the word is a name. The viewer cannot select
  a name that contains a comma, is shaped like a line range (`7`, `3-5`), or is
  `none` or `off`.
- An unterminated `start:<spot>` runs to the end of the file, with a warning. An
  `end:<spot>` with no open start of that name, or an empty name (`start:`), is
  warned about and skipped.

## Output

`snippets.json` maps each `name@file` key to an entry:

```json
{
  "wiring@AutosaveService.java": {
    "code": "public class AutosaveService {\n ...",
    "lines": [[14, 2], [17, 1], [19, 3]],
    "spotlight": [[3, 3], [7, 9]]
  }
}
```

- `code`: the snippet text.
- `lines`: where each line of `code` came from, as `[firstSourceLine, count]`
  runs. Gaps between runs are source lines the snippet leaves out (ignored
  blocks, marker lines). `[null, 1]` is the blank line inserted between additive
  segments, which has no source line. The viewer uses this for
  `line-numbers="file"`.
- `spotlight` (only when the snippet has one): 1-based, inclusive `[from, to]`
  ranges of lines in `code`.
- `spotlights` (only when the snippet has a
  [named spotlight](#named-spotlights)): the same kind of ranges, keyed by
  spotlight name.

The viewer also accepts a bare code string as a value, so a `snippets.json`
written by an older extractor keeps rendering.

## Ways to run it

Pick the channel that fits the consumer:

| Consumer                          | Channel             |
| --------------------------------- | ------------------- |
| JS/TS repo (has Node)             | **npm / npx**       |
| Java or any repo (no Node)        | **GitHub Action**   |
| Any CI or local, pinned toolchain | **container image** |

### As a GitHub Action

The repo ships a composite action that runs the published image, so it works in
**any** repo — Node, Java/Gradle, Maven, whatever — with no local toolchain.
Add one step:

```yaml
# .github/workflows/snippets.yml
name: snippets
on:
  push:
    branches: [main]

jobs:
  extract:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Extract snippets
        uses: matrica-code/snippet-viewer/extractor@main # pin to extractor-vX.Y.Z for reproducibility
        with:
          snippet-file: snippets.json # output path, relative to repo root
          paths: src # space-separated dirs/files to scan
          upload-artifact: "true" # also upload the result as a workflow artifact
          # reset: "true"            # start from {} (default); set "false" to merge
          # artifact-name: snippets  # artifact name (default: snippets)
          # image-tag: "1.0.0"       # which ghcr.io image tag to run (default: latest)
```

A **Java repo** is identical — just point `paths` at the sources:

```yaml
- uses: matrica-code/snippet-viewer/extractor@main
  with:
    snippet-file: docs/snippets.json
    paths: src/main/java
```

The action requires a Linux runner with Docker available (GitHub-hosted
`ubuntu-latest` has it). It pulls `ghcr.io/matrica-code/snippet-extractor` and
runs it over your checked-out workspace.

#### Action inputs

| Input                     | Default         | Description                                                    |
| ------------------------- | --------------- | -------------------------------------------------------------- |
| `snippet-file`            | `snippets.json` | Output JSON path, relative to the repo root.                   |
| `paths`                   | `.`             | Space-separated dirs/files to scan, relative to the repo root. |
| `reset`                   | `true`          | Start from `{}`; set `false` to merge into an existing file.   |
| `image-tag`               | `latest`        | Which `ghcr.io/matrica-code/snippet-extractor` tag to run.     |
| `upload-artifact`         | `false`         | Upload the generated file as a workflow artifact.              |
| `artifact-name`           | `snippets`      | Artifact name (when `upload-artifact` is `true`).              |
| `artifact-retention-days` | `90`            | Artifact retention (when `upload-artifact` is `true`).         |

The generated file also stays in the workspace at `$GITHUB_WORKSPACE/<snippet-file>`,
so a later step in the same job can read it directly — commit it, deploy it to your
snippet-viewer host, or push it to a blob store (S3/R2/GCS/Azure). The action exposes
its path as the `snippet-file` output too.

A later step can grab it via the output:

```yaml
- id: snippets
  uses: matrica-code/snippet-viewer/extractor@main
  with:
    paths: src
- run: aws s3 cp "${{ steps.snippets.outputs.snippet-file }}" s3://my-bucket/snippets.json --content-type application/json
```

### Via npm / npx (Node repos)

No install step needed — run the published package directly:

```bash
npx @matrica-code/snippet-extractor --reset --snippetFile=snippets.json src
```

(`npx <package>` runs the bin that shares the package's name, so the package
ships a `snippet-extractor` bin; `extract-snippets` is kept as an alias.)

Or add it as a dev dependency and wire a script:

```jsonc
// package.json
{
  "scripts": {
    "snippets": "snippet-extractor --reset --snippetFile=public/snippets.json src"
  },
  "devDependencies": {
    "@matrica-code/snippet-extractor": "^1.0.0"
  }
}
```

(The Tree-sitter grammars are native addons; npm fetches prebuilt binaries for
common platforms, falling back to a local compile if none match.)

### With a container (Docker or Podman)

OCI-standard image, so `podman` and `docker` are interchangeable. All paths are
relative to `/work`, the mount point for the repo you're scanning.

```bash
# pull the published image...
podman run --rm -v "$PWD":/work \
  ghcr.io/matrica-code/snippet-extractor:latest \
  --reset --snippetFile=/work/snippets.json /work/src

# ...or build it locally from this directory
podman build -t snippet-extractor extractor        # or: docker build ...
```

On macOS, Podman is daemonless and avoids the Docker Desktop GUI/login gate:

```bash
podman machine init    # one-time, if you have no machine yet
podman machine start
```

If the CLI isn't on `PATH`, the macOS installer puts it at `/opt/podman/bin/podman`.

### Locally from source (Node)

```bash
cd extractor && npm install --legacy-peer-deps   # see the Testing note on this flag
node extractSnippets.mjs --reset --snippetFile=../example/snippets.json [<dir|file> ...]
```

`--reset` starts from `{}`; omit it to merge into an existing file.

## Test harness (live preview)

To see what snippets an annotated file yields *before* wiring it into CI, run
the local harness and paste code into the page:

```bash
cd extractor && npm run harness    # -> http://localhost:8787
```

Left pane: filename (the extension picks the grammar) and your annotated
source, re-extracted as you type. Right pane: every snippet the extractor
produced, rendered through the real `<snippet-viewer>` component — same
highlighting and chrome your docs readers get — with the raw text and the
resulting `snippets.json` one click away. It runs the same `extractFromSource`
as the CLI/action, so the preview is exactly what CI would emit.

## Testing

```bash
cd extractor && npm install --legacy-peer-deps   # once, to pull the Tree-sitter grammars
npm test                                          # runs extractSnippets.test.mjs via `node --test`
```

> The `--legacy-peer-deps` flag is currently required: several grammars
> (`tree-sitter-c`, `tree-sitter-java`, `@tree-sitter-grammars/tree-sitter-xml`, …)
> declare peer ranges that predate the pinned `tree-sitter` version, so a
> plain `npm install` fails with `ERESOLVE`. It's a benign resolution mismatch —
> the grammars build and run fine.

`extractSnippets.test.mjs` drives `extractFromSource` directly — each case is a
small source string paired with its expected snippet — and covers every marker
use case across JS/TS/TSX, Java, C/C++/Arduino and XML (whole-file mode, `ignore` scoping,
`ignore start`/`ignore end` blocks, additive segments, terminators,
decorator/annotation handling) plus regressions for the
annotation/`modifiers` extraction bug. It also re-extracts the committed
`.github/smoke-test` fixtures so they stay in sync with the extractor. Add a
test alongside any new marker behavior or language grammar.

## Publishing

**The tag is the source of truth for the version** — to release, just push a tag.
Both workflows derive the version from it, so there is no `package.json` bump to
keep in sync.

```bash
git tag extractor-v1.0.3
git push origin extractor-v1.0.3
```

That fires two workflows:

- `.github/workflows/extractor-npm.yml` → sets the package version to the tag's
  version and publishes `@matrica-code/snippet-extractor` to npm through
  [trusted publishing](https://docs.npmjs.com/trusted-publishers) (no token
  secret; the package's Trusted Publisher on npmjs.com names this repo and
  `extractor-npm.yml`).
- `.github/workflows/extractor-image.yml` → builds the multi-arch image and pushes
  `ghcr.io/matrica-code/snippet-extractor:1.0.3` + `:latest` (uses the built-in
  `GITHUB_TOKEN`).

The `version` in `extractor/package.json` is only a default for manual
`workflow_dispatch` runs; tagged releases override it. npm refuses to republish a
version that already exists, so each release tag must use a new version number.

## CLI

```
extractSnippets.mjs --snippetFile=<path> [--reset] <dir-or-file> [<dir-or-file> ...]
```

| Flag                   | Meaning                                                                   |
| ---------------------- | ------------------------------------------------------------------------- |
| `--snippetFile=<path>` | Output JSON file (merged into unless `--reset`). Required.                |
| `--reset`              | Start from `{}` instead of merging.                                       |
| `<dir-or-file> ...`    | Roots to scan recursively (`node_modules`, `dist`, `.git`, etc. skipped). |

## Developing the extractor

The extractor is a plain Node script with no build step. The npm package, the
GitHub Action and the container image all run this same `extractSnippets.mjs`,
so what you see running it from the checkout is what consumers get.

### 1. Set up (once)

```bash
cd extractor
npm install --legacy-peer-deps   # see the Testing note on this flag
```

### 2. Add a language

Install the grammar, then register it in `LANGUAGES` in `extractSnippets.mjs`:

```bash
npm install <tree-sitter-grammar-package> --legacy-peer-deps
```

| Field        | Meaning                                                                          |
| ------------ | -------------------------------------------------------------------------------- |
| key          | The file extension, e.g. `".xml"`.                                               |
| `load()`     | Returns the grammar.                                                             |
| `comments`   | The grammar's comment node types (where markers live).                           |
| `wholeFile`  | Node types that, when marked, emit the whole file (an import or include).        |
| `decorators` | Node types that precede a declaration as siblings (JS/TS `@decorator`).          |
| `bodies`     | Body node types, only for a grammar with no `body` field (XML has no fields).    |

Leaving out `bodies` when the grammar needs it makes a marker nested inside a
construct truncate the snippet that covers the whole construct.

### 3. Run it on real files

Point the script at any file or directory on disk and read the JSON:

```bash
node extractSnippets.mjs --reset --snippetFile=/tmp/out.json path/to/sample.ext
jq . /tmp/out.json
```

Edit the extractor and re-run; there is nothing to rebuild.

### 4. See it rendered

Use the [test harness](#test-harness-live-preview): set the filename to one with
the new extension and paste in your sample file.

- The harness loads the extractor once at startup. After editing
  `extractSnippets.mjs`, restart it (`npm run harness:stop && npm run harness`),
  or start it as `node --watch harness.mjs` to restart on every save.
- It reads `../snippet-viewer.js` from disk on every request, so viewer changes
  only need a page reload.
- Highlighting needs the extension mapped in `languageMap` in
  `snippet-viewer.js`. If Prism's grammar for the language isn't in Prism core,
  also add it to the component list in `loadPrism`. Without that the snippet
  renders as plain text and the console logs
  `no Prism grammar registered for …`.

### 5. Lock it in with tests

- Add cases to `extractSnippets.test.mjs`.
- Add a sample file under `.github/smoke-test/fixtures/<lang>/`, then add its
  keys to the "smoke fixtures produce the expected snippet set" test and a mode
  for it to `.github/smoke-test/validate.sh`.

```bash
npm test                                   # extractor tests (in extractor/)
(cd .. && npm test)                        # viewer tests
node extractSnippets.mjs --reset --snippetFile=/tmp/out.json ../.github/smoke-test/fixtures
bash ../.github/smoke-test/validate.sh /tmp/out.json all   # the checks CI runs
```

### 6. Try it in a real project

Run the checkout's script against the project, with nothing installed there:

```bash
cd ~/Code/some-project
node ~/Code/snippet-viewer/extractor/extractSnippets.mjs --reset --snippetFile=docs/snippets.json src
```

To test it as an installed package, publish a prerelease to a local registry
(such as Verdaccio) and `npm install @matrica-code/snippet-extractor` in the
project. The registry refuses a version it already has, so set a new one first,
and revert `package.json` afterwards:

```bash
cd extractor
npm version 1.0.3-dev.0 --no-git-tag-version
npm publish
```
