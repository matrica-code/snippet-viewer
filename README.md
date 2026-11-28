# Snippet Viewer

A vanilla web component for displaying syntax-highlighted code snippets from a JSON file. Designed for use in WordPress and static sites.

This repo is two halves of one pipeline:

- **Viewer (this component)** — the _consumer_: renders a `snippets.json` keyed `name@filename.ext`.
- **[`extractor/`](extractor/README.md)** — the _producer_: harvests `// extract-code` markers from your source (JS/TS/TSX, Java, C/C++/Arduino, XML such as Maven `pom.xml`) into exactly that `snippets.json`. Runs as an npm package (`npx @matrica-code/snippet-extractor`), a GitHub Action, or a container image.

## Features

- Syntax highlighting via Prism.js (loaded automatically from CDN)
- Auto-detects language from file extension
- Shared cache across all instances (single fetch per source)
- Shadow DOM isolation (safe for WordPress, no style conflicts)
- Provider component for sharing config across multiple viewers
- Named sources for pulling from multiple snippet files via one central manifest
- Supports TypeScript, JavaScript, JSX, TSX, Java, Python, Bash, JSON, YAML, and more

## Installation

Include the script in your HTML:

```html
<script src="https://your-site.netlify.app/snippet-viewer.js"></script>
```

## Usage

### 1. Create a snippets.json file

```json
{
  "hello-world@example.ts": "function helloWorld() {\n  console.log('Hello!');\n}",
  "counter@model.ts": "export class Counter {\n  count = 0;\n  increment() { this.count++; }\n}"
}
```

### 2. Use the component

```html
<snippet-viewer
  snippet="hello-world@example.ts"
  snippet-host="https://your-site.com/path/to/snippets"
>
</snippet-viewer>
```

### 3. Multiple snippets with Provider

Use `<snippet-provider>` to avoid repeating the host:

```html
<snippet-provider snippet-host="https://your-site.com/snippets">
  <h2>Getting Started</h2>
  <snippet-viewer snippet="hello-world@example.ts"></snippet-viewer>

  <h2>Advanced Usage</h2>
  <snippet-viewer snippet="counter@model.ts"></snippet-viewer>
</snippet-provider>
```

### 4. Site-wide Default (WordPress)

Set a global default host so you don't need provider or attributes on every viewer.

**Option A: Meta tag (recommended)**

Add to your theme header:

```html
<meta name="snippet-host" content="https://your-site.netlify.app" />
<script src="https://your-site.netlify.app/snippet-viewer.js"></script>
```

**Option B: JavaScript API**

```html
<script src="https://your-site.netlify.app/snippet-viewer.js"></script>
<script>
  SnippetViewer.setDefaultHost("https://your-site.netlify.app");
</script>
```

Then in any post/page, just use:

```html
<snippet-viewer snippet="my-function@example.ts"></snippet-viewer>
```

### 5. Multiple snippet files with Named Sources

When your snippets live in **more than one file** (e.g. one per language, product, or
repo), give each file a name and let viewers reference it with a `source` attribute.
The `snippet-host` path always resolves to a single `snippets.json`; named sources let
one page mix several files and keep the URL mapping in one place.

**Option A: Manifest (recommended)** — register a manifest once in your theme header:

```html
<meta name="snippet-sources" content="https://your-cdn.com/sources.json" />
```

where `sources.json` maps names to full URLs:

```json
{
  "java": "https://your-cdn.com/java-snippets.json",
  "frontend": "https://your-cdn.com/frontend-snippets.json"
}
```

**Option B: JavaScript API** — register names in your theme header:

```html
<script>
  SnippetViewer.setSources({
    java: "https://your-cdn.com/java-snippets.json",
    frontend: "https://your-cdn.com/frontend-snippets.json",
  });
</script>
```

Then reference a `source` per viewer — or set a default on a provider and override it
on individual viewers:

```html
<snippet-viewer source="java" snippet="widget-service@WidgetService.java"></snippet-viewer>

<snippet-provider source="frontend">
  <!-- inherit the provider's "frontend" source -->
  <snippet-viewer snippet="counter@Counter.tsx"></snippet-viewer>
  <!-- a single viewer can opt into a different source -->
  <snippet-viewer source="java" snippet="describe@WidgetMembers.java"></snippet-viewer>
</snippet-provider>
```

Resolution rules:

- A `source` name wins over `snippet-host`; without a `source`, the legacy
  `{snippet-host}/snippets.json` path is used, so existing pages keep working.
- A viewer's own `source` / `snippet-host` wins over a provider's, so a subtree can
  default to one file and opt individual viewers into another.
- The manifest is fetched once and each source is cached by URL, so a given file is
  only downloaded once no matter how many viewers reference it.

A full working example (manifest + two extra source files) lives in
[`example/`](example/index.html).

### 6. Display options

Four attributes change how a snippet is drawn without re-fetching it:

```html
<!-- No filename bar, for embedding in a page that already says what this is.
     The copy button floats in the corner and appears on hover. -->
<snippet-viewer snippet="counter@Counter.tsx" no-header></snippet-viewer>

<!-- Fade the top and bottom edges (or fade="top" / fade="bottom") so the snippet
     reads as an excerpt of a larger file. Fade also hides the header. -->
<snippet-viewer snippet="counter@Counter.tsx" fade></snippet-viewer>

<!-- Number lines as they are in the source file, gaps included. -->
<snippet-viewer snippet="wiring@AutosaveService.java" line-numbers="file"></snippet-viewer>

<!-- Spotlight lines 3-5 and 12; the rest is dimmed. Overrides the extractor's spotlight. -->
<snippet-viewer snippet="wiring@AutosaveService.java" spotlight="3-5, 12"></snippet-viewer>

<!-- Spotlight by name: light one or several of the snippet's named spotlights. -->
<snippet-viewer snippet="dispenser@Dispenser.ts" spotlight="get-state, set-power"></snippet-viewer>
```

- **`line-numbers`**: `snippet` (default) numbers the snippet 1..n. `file` uses
  the line numbers the extractor recorded from the source file. Lines it
  dropped (ignored blocks, marker lines) show as a jump in the numbers, and the
  blank line joining two [additive segments](extractor/README.md#additive-snippets)
  shows `⋮`. `none` hides the number column. A snippet without recorded line
  numbers (an older `snippets.json`) falls back to `snippet` numbering.
- **`spotlight`**: the extractor writes spotlight ranges from
  `extract-code spotlight start` / `end` markers (see the
  [extractor docs](extractor/README.md#spotlight)). The attribute replaces them
  for one viewer; `spotlight="none"` turns them off. Its value is a
  comma-separated list, and the lit lines are the union of its tokens:
  - A token shaped like a line or a line range (`12`, `3-5`) is always line
    numbers of the snippet.
  - Any other token is the name of one of the snippet's
    [named spotlights](extractor/README.md#named-spotlights):
    `spotlight="get-state"`, `spotlight="get-state, set-power"`.
  - Names and line ranges can be mixed: `spotlight="get-state, 12"`.
  - A name the snippet does not have is skipped without a message, as a
    malformed line range is. If no token resolves, nothing is dimmed.
  - `none` or `off` as the whole value switches spotlighting off, so a spotlight
    with one of those names, or with a name shaped like a line range, cannot be
    selected by name.

  Changing the attribute on a live element redraws the lit lines without
  re-fetching.
- `no-header`, `fade` and `line-numbers` can also be set on a
  `<snippet-provider>` to apply to every viewer inside it. A viewer's own
  attribute wins, so `fade="none"` opts one viewer out of a provider's fade.

Two CSS custom properties tune the look, set on the element or any ancestor:
`--snippet-dim-opacity` (default `0.35`) and `--snippet-fade-size` (default `min(7em, 30%)`: 7em, but never more than 30% of the snippet's height).

## Snippet JSON Format

Each value in `snippets.json` is either the code as a string, or the object the
extractor writes:

```json
{
  "hello-world@example.ts": "function helloWorld() {}",
  "wiring@AutosaveService.java": {
    "code": "public class AutosaveService {\n  ...",
    "lines": [[14, 2], [17, 1], [19, 3]],
    "spotlight": [[3, 3], [7, 9]],
    "spotlights": { "get-state": [[2, 4]], "set-power": [[6, 8]] }
  }
}
```

- `lines`: `[firstSourceLine, count]` runs mapping each code line to its line in
  the source file; `[null, 1]` is the unnumbered blank line between additive
  segments.
- `spotlight` (optional): 1-based, inclusive `[from, to]` ranges of the
  snippet's own lines.
- `spotlights` (optional): the same kind of ranges per named spotlight, picked
  with `spotlight="<name>"`.

## Snippet Key Format

Keys follow the pattern: `name@filename.ext`

- **name**: Identifier for the snippet (can be anything)
- **filename.ext**: Displayed in the header; extension determines syntax highlighting

Examples:

- `counter-model@counter.ts` → TypeScript highlighting
- `main-class@App.java` → Java highlighting
- `config@settings.json` → JSON highlighting
- `dependencies@pom.xml` → XML highlighting

## Attributes

### `<snippet-viewer>`

| Attribute      | Description                                                            |
| -------------- | --------------------------------------------------------------------- |
| `snippet`      | Key to look up in the JSON file                                       |
| `snippet-host` | Base URL where `snippets.json` is located                            |
| `source`       | Named source to fetch from (see [Named Sources](#5-multiple-snippet-files-with-named-sources)); takes precedence over `snippet-host` |
| `theme`        | Prism theme name or stylesheet URL for this viewer                    |
| `no-header`    | Hide the filename bar; the copy button floats in the corner           |
| `fade`         | Fade the edges: bare or `both`, `top`, `bottom`, or `none`. Implies `no-header` |
| `line-numbers` | `snippet` (default), `file`, or `none`                                 |
| `spotlight`    | Line ranges (`3-5, 12`) and/or named spotlights (`get-state, set-power`) to spotlight, or `none`; overrides the extractor's |

### `<snippet-provider>`

| Attribute      | Description                                                               |
| -------------- | ------------------------------------------------------------------------ |
| `snippet-host` | Shared base URL for all child `<snippet-viewer>` elements                |
| `source`       | Shared named source for all child `<snippet-viewer>` elements            |
| `no-header`, `fade`, `line-numbers` | Defaults for child viewers; a viewer's own attribute wins |

### JavaScript API

| Method                          | Description                                          |
| ------------------------------- | ---------------------------------------------------- |
| `SnippetViewer.setDefaultHost(url)` | Global default host for viewers without one      |
| `SnippetViewer.setSource(name, url)` | Register a single named source                  |
| `SnippetViewer.setSources(map)` | Register named sources from a `{ name: url }` object |
| `SnippetViewer.setTheme(name)`  | Prism theme (`tomorrow`, `okaidia`, `twilight`, …)   |

## Supported Languages

TypeScript, JavaScript, JSX, TSX, Java, Python, Ruby, Go, Rust, C, C++, Arduino, XML (`.xml`, `.xsd`, `.xsl`, `.xslt`, `.svg`), Bash, JSON, YAML, HTML, CSS, SCSS, SQL, Markdown

## Hosting

The component and snippets can be hosted anywhere that serves static files:

- **Netlify** (recommended)
- **GitHub Pages**
- **Cloudflare Pages**
- **Your WordPress uploads folder**

### CORS

If hosting snippets on a different domain than your site, ensure CORS headers are set:

```
Access-Control-Allow-Origin: *
```

## Development

```bash
# Serve locally
npx serve .

# Open demo
open http://localhost:3000/example/
```

## License

MIT
