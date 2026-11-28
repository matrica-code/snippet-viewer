/**
 * SnippetViewer Web Component
 *
 * Fetches and displays code snippets from a JSON file.
 *
 * Usage (standalone):
 *   <snippet-viewer
 *     snippet="counter-model@counter-model.ts"
 *     snippet-host="https://example.com/snippets">
 *   </snippet-viewer>
 *
 * Usage (with provider - recommended for multiple snippets from one source):
 *   <snippet-provider snippet-host="https://example.com/snippets">
 *     <snippet-viewer snippet="counter-model@counter-model.ts"></snippet-viewer>
 *     <snippet-viewer snippet="future-model@futures-model.ts"></snippet-viewer>
 *   </snippet-provider>
 *
 * Usage (named sources - for MULTIPLE snippet files):
 *   Register names -> URLs once (see WordPress Option 3 below), then reference a
 *   `source` per viewer or per provider. A viewer's own source/host wins over a
 *   provider's, so a subtree can default to one file and opt a viewer into another:
 *
 *   <snippet-viewer source="java" snippet="java-class@WidgetService.java"></snippet-viewer>
 *   <snippet-provider source="react">
 *     <snippet-viewer snippet="react-component@Counter.tsx"></snippet-viewer>
 *     <snippet-viewer source="java" snippet="java-method@WidgetMembers.java"></snippet-viewer>
 *   </snippet-provider>
 *
 * WordPress usage (Option 1 - meta tag, add to theme header):
 *   <meta name="snippet-host" content="https://your-site.netlify.app">
 *   <meta name="snippet-theme" content="okaidia">
 *   <script src="https://your-cdn.com/snippet-viewer.js"></script>
 *
 * WordPress usage (Option 2 - JavaScript, add to theme header):
 *   <script src="https://your-cdn.com/snippet-viewer.js"></script>
 *   <script>
 *     SnippetViewer.setDefaultHost('https://your-site.netlify.app');
 *     SnippetViewer.setTheme('okaidia');
 *   </script>
 *
 * Available themes: 'tomorrow' (default), 'okaidia', 'twilight', 'coy', 'solarizedlight', 'dark'
 *
 * WordPress usage (Option 3 - named sources for MULTIPLE files):
 *   A. Manifest (recommended - update one JSON, every post follows):
 *      <meta name="snippet-sources" content="https://your-cdn.com/sources.json">
 *      where sources.json is:
 *        { "java": "https://.../java.json", "react": "https://.../react.json" }
 *   B. Or register in JS (theme header):
 *      <script>
 *        SnippetViewer.setSources({
 *          java: 'https://your-cdn.com/java.json',
 *          react: 'https://your-cdn.com/react.json',
 *        });
 *      </script>
 *   Then in posts: <snippet-viewer source="java" snippet="java-class@WidgetService.java">
 *
 * Then in any post/page, just use:
 *   <snippet-viewer snippet="my-code@example.ts"></snippet-viewer>
 *
 * Resolution: a `source` name maps to a full snippets.json URL via the registry;
 * otherwise the component fetches {snippetHost}/snippets.json (legacy default).
 * The JSON is cached per-URL, so a provider (or repeated viewers) fetch each
 * source only once.
 */
(function (global) {
  "use strict";

  // Shared cache across all instances (keyed by URL)
  const snippetCache = new Map();
  // Track in-flight requests to prevent duplicate fetches
  const pendingRequests = new Map();

  // Global configuration - can be set before or after script loads
  const config = {
    snippetHost: null,
    theme: null,
  };

  // Default theme if none configured
  const DEFAULT_THEME = "tomorrow"; // Options: 'tomorrow', 'okaidia', 'twilight', 'coy', 'solarizedlight', 'dark'

  /**
   * Set global snippet host for all viewers.
   * Call this once in your site header and all snippet-viewers will use it automatically.
   *
   * Usage:
   *   SnippetViewer.setDefaultHost('https://your-site.netlify.app');
   *
   * Or via meta tag (parsed automatically):
   *   <meta name="snippet-host" content="https://your-site.netlify.app">
   */
  function setDefaultHost(host) {
    config.snippetHost = host;
  }

  function getDefaultHost() {
    // Check for meta tag if no host configured
    if (!config.snippetHost) {
      const meta = document.querySelector('meta[name="snippet-host"]');
      if (meta) {
        config.snippetHost = meta.getAttribute("content");
      }
    }
    return config.snippetHost;
  }

  /**
   * Set the global Prism.js theme for syntax highlighting. The value is either a
   * built-in Prism theme name (resolved against the CDN) or a full stylesheet
   * URL for a custom theme. Mirrors setDefaultHost: set it once in your header,
   * or via <meta name="snippet-theme">. An individual <snippet-viewer theme="...">
   * attribute overrides it.
   *
   * Usage:
   *   SnippetViewer.setTheme('okaidia');                          // built-in name
   *   SnippetViewer.setTheme('https://cdn.example.com/my.css');   // custom URL
   *
   * Or via meta tag (parsed automatically):
   *   <meta name="snippet-theme" content="okaidia">
   *
   * Built-in names: 'tomorrow', 'okaidia', 'twilight', 'coy', 'solarizedlight', 'dark'
   */
  function setTheme(theme) {
    config.theme = theme;
  }

  function getTheme() {
    // Check for meta tag if no theme configured
    if (!config.theme) {
      const meta = document.querySelector('meta[name="snippet-theme"]');
      if (meta) {
        config.theme = meta.getAttribute("content");
      }
    }
    return config.theme || DEFAULT_THEME;
  }

  // ---------------------------------------------------------------------------
  // Named snippet sources
  //
  // A viewer/provider can name a `source` instead of a `snippet-host`. Names map
  // to full snippets.json URLs via this registry, populated either:
  //   * programmatically — SnippetViewer.setSource('java', 'https://.../java.json')
  //                        SnippetViewer.setSources({ java: '...', react: '...' })
  //   * via a manifest    — <meta name="snippet-sources" content="https://.../sources.json">
  //                        where sources.json is { "java": "...", "react": "..." }
  //
  // The legacy `snippet-host` path (-> `{host}/snippets.json`) is unchanged and
  // used whenever no `source` is given, so existing pages keep working.
  // ---------------------------------------------------------------------------
  const sources = new Map(); // name -> snippets.json URL
  let sourcesManifestPromise = null;

  /**
   * Register a single named source. Wins over anything in the manifest with the
   * same name (programmatic config is treated as authoritative).
   */
  function setSource(name, url) {
    sources.set(name, url);
  }

  /** Register several named sources at once: setSources({ java: '...', react: '...' }). */
  function setSources(map) {
    Object.entries(map || {}).forEach(([name, url]) => sources.set(name, url));
  }

  /**
   * Lazily fetch the `<meta name="snippet-sources">` manifest (once) and merge
   * it into the registry. Programmatically-set names are never clobbered.
   * Always resolves (a failed manifest is logged, not thrown) so a bad manifest
   * doesn't wedge every viewer.
   */
  function ensureSourcesLoaded() {
    if (sourcesManifestPromise) return sourcesManifestPromise;

    const meta = document.querySelector('meta[name="snippet-sources"]');
    const manifestUrl = meta && meta.getAttribute("content");
    if (!manifestUrl) {
      sourcesManifestPromise = Promise.resolve();
      return sourcesManifestPromise;
    }

    sourcesManifestPromise = (async () => {
      try {
        const response = await fetch(manifestUrl);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const map = await response.json();
        Object.entries(map).forEach(([name, url]) => {
          if (!sources.has(name)) sources.set(name, url);
        });
      } catch (err) {
        console.error(`snippet-viewer: failed to load sources manifest: ${err.message}`);
      }
    })();
    return sourcesManifestPromise;
  }

  /**
   * Resolve the snippets.json URL for a viewer/provider. A `source` name takes
   * precedence; otherwise fall back to the legacy `{host}/snippets.json`.
   * Returns null when nothing is configured (caller renders an error).
   */
  async function resolveSnippetUrl({ source, host }) {
    if (source) {
      await ensureSourcesLoaded();
      const url = sources.get(source);
      if (!url) {
        throw new Error(`Unknown snippet source "${source}"`);
      }
      return url;
    }
    const resolvedHost = host || getDefaultHost();
    if (!resolvedHost) return null;
    return `${resolvedHost.replace(/\/$/, "")}/snippets.json`;
  }

  /**
   * Fetch (and cache) a snippets.json by its fully-resolved URL. Shared by the
   * viewer and the provider; the cache and in-flight dedup are keyed by URL, so
   * different sources coexist and the same source is only fetched once.
   */
  function fetchSnippetsByUrl(url) {
    if (snippetCache.has(url)) return Promise.resolve(snippetCache.get(url));
    if (pendingRequests.has(url)) return pendingRequests.get(url);

    const fetchPromise = (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const data = await response.json();
        snippetCache.set(url, data);
        return data;
      } finally {
        // Clear the in-flight marker on success *and* failure, so a transient
        // error doesn't leave a permanently-rejected promise cached for retries.
        pendingRequests.delete(url);
      }
    })();

    pendingRequests.set(url, fetchPromise);
    return fetchPromise;
  }

  // Prism.js CDN URLs
  const PRISM_CDN = "https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0";

  // Map file extensions to Prism language classes
  const languageMap = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    json: "json",
    html: "html",
    css: "css",
    scss: "scss",
    py: "python",
    rb: "ruby",
    go: "go",
    rs: "rust",
    java: "java",
    sh: "bash",
    bash: "bash",
    yml: "yaml",
    yaml: "yaml",
    md: "markdown",
    sql: "sql",
    c: "c",
    h: "c",
    cpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    hpp: "cpp",
    ino: "arduino",
    // XML family. Prism core registers `xml` itself (an extension of `markup`),
    // so these need no component in the loader list below.
    xml: "xml",
    xsd: "xml",
    xsl: "xml",
    xslt: "xml",
    svg: "xml",
  };

  // Load Prism.js dynamically
  let prismLoading = null;
  let prismReady = false;

  async function loadPrism() {
    // If fully loaded, return immediately
    if (prismReady && global.Prism) return global.Prism;

    // If loading in progress, wait for it
    if (prismLoading) return prismLoading;

    prismLoading = new Promise((resolve, reject) => {
      // Load core Prism (CSS theme is loaded in each shadow DOM)
      const script = document.createElement("script");
      script.src = `${PRISM_CDN}/prism.min.js`;
      script.onload = () => {
        // Load additional language components. (Line numbers are drawn by the
        // viewer itself — see renderRows — so no Prism plugins are needed.)
        const languages = [
          "typescript",
          "jsx",
          "tsx",
          "bash",
          "json",
          "yaml",
          "python",
          "java",
          "c",
          "cpp",
          "arduino",
        ];
        let loadedCount = 0;

        languages.forEach((lang) => {
          const langScript = document.createElement("script");
          langScript.src = `${PRISM_CDN}/components/prism-${lang}.min.js`;
          // Dynamically inserted scripts are async by default and run in
          // arrival order. Prism components extend grammars registered by
          // earlier components (tsx needs jsx and typescript), so force
          // execution in the list order above.
          langScript.async = false;
          langScript.onload = langScript.onerror = () => {
            loadedCount++;
            if (loadedCount === languages.length) {
              prismReady = true;
              resolve(global.Prism);
            }
          };
          document.head.appendChild(langScript);
        });
      };
      script.onerror = reject;
      document.head.appendChild(script);
    });

    return prismLoading;
  }

  // Highlight `code` as `language` and return Prism's HTML, or null when Prism
  // has no grammar for it (the caller keeps the plain text it already shows).
  // Say so when the grammar is missing: that is a loader bug, not a normal state.
  function highlightToHtml(Prism, code, language, label) {
    if (!Prism) return null;
    const grammar = Prism.languages[language];
    if (grammar) return Prism.highlight(code, grammar, language);
    console.warn(
      `snippet-viewer: no Prism grammar registered for "${language}" (${label}); rendering as plain text`,
    );
    return null;
  }

  function escapeHtml(text) {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  // ---------------------------------------------------------------------------
  // Per-line rendering
  //
  // The viewer draws every line itself — number column, gaps, spotlight — rather
  // than leaning on Prism's line-numbers plugin, which can only count up from a
  // fixed start and has no notion of dimming.
  // ---------------------------------------------------------------------------

  // A snippets.json value is either the code string (older files) or the
  // extractor's { code, lines, spotlight, spotlights } entry. Anything else is
  // unusable.
  function normalizeEntry(value) {
    if (typeof value === "string") return { code: value };
    if (value && typeof value.code === "string") return value;
    return null;
  }

  // The code's lines, ignoring the single trailing newline a whole-file
  // snippet ends with.
  function codeLines(code) {
    return code.replace(/\n$/, "").split("\n");
  }

  // Split highlighted HTML into one well-formed HTML string per line. A token
  // can span lines (a block comment, a template string), so each line closes the
  // tags still open at its end and the next line reopens them.
  function splitHighlightedLines(html) {
    const lines = [];
    const open = []; // [{ tag: "<span ...>", name: "span" }] in effect
    let current = "";
    const re = /<(\/?)([a-zA-Z][\w-]*)[^>]*>|\n|[^<\n]+/g;
    let m;
    const closeAll = () =>
      open.map(({ name }) => `</${name}>`).reverse().join("");
    while ((m = re.exec(html))) {
      const token = m[0];
      if (token === "\n") {
        lines.push(current + closeAll());
        current = open.map(({ tag }) => tag).join("");
      } else {
        if (m[2]) {
          if (m[1]) open.pop();
          else open.push({ tag: token, name: m[2] });
        }
        current += token;
      }
    }
    lines.push(current + closeAll());
    return lines;
  }

  // Gutter label for each of `count` lines. "snippet" numbers 1..n. "file" uses
  // the extractor's [firstSourceLine, count] runs, where an unnumbered run
  // ([null, n], an additive-segment separator) yields null. Without runs, or
  // with runs that don't cover exactly `count` lines, fall back to 1..n: a
  // wrong file line number is worse than a relative one.
  function lineLabels(entry, mode, count) {
    const relative = Array.from({ length: count }, (_, i) => i + 1);
    if (mode !== "file" || !Array.isArray(entry.lines)) return relative;
    const labels = [];
    for (const [start, n] of entry.lines) {
      for (let i = 0; i < n; i++) labels.push(start == null ? null : start + i);
    }
    return labels.length === count ? labels : relative;
  }

  // Parse a spotlight attribute ("3-5, 12") into [[3, 5], [12, 12]]. "none"
  // (or "off") yields [] to switch an extractor-supplied spotlight off.
  function parseLineRanges(text) {
    if (/^\s*(none|off)\s*$/i.test(text)) return [];
    const ranges = [];
    for (const part of text.split(",")) {
      const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
      if (!m) continue;
      const from = Number(m[1]);
      const to = m[2] ? Number(m[2]) : from;
      ranges.push([Math.min(from, to), Math.max(from, to)]);
    }
    return ranges;
  }

  // Resolve a spotlight attribute against an entry. Each comma-separated token
  // shaped like a line range (`3`, `3-5`) is one; any other token names one of
  // the entry's `spotlights`. A name the entry lacks contributes nothing.
  function spotlightRanges(text, entry) {
    if (/^\s*(none|off)\s*$/i.test(text)) return [];
    const named = (entry && entry.spotlights) || {};
    const ranges = [];
    for (const part of text.split(",")) {
      const token = part.trim();
      const lines = parseLineRanges(token);
      if (lines.length) ranges.push(...lines);
      else if (Object.prototype.hasOwnProperty.call(named, token) && Array.isArray(named[token])) {
        ranges.push(...named[token]);
      }
    }
    return ranges;
  }

  // The set of 1-based spotlit lines, or null when nothing is spotlit (so no
  // line is dimmed).
  function spotlightSet(ranges) {
    if (!Array.isArray(ranges) || !ranges.length) return null;
    const set = new Set();
    for (const [from, to] of ranges) {
      for (let n = from; n <= to; n++) set.add(n);
    }
    return set;
  }

  // One block per line: an optional gutter cell and the line's code. A null
  // label is an unnumbered separator, drawn as ⋮. Gaps within a segment
  // (ignored or marker lines) show only as a jump in the numbers: marking each
  // one would flag every stripped marker line.
  function renderRows(lineHtmls, { labels, spot, gutter }) {
    return lineHtmls
      .map((html, i) => {
        const label = labels[i];
        const classes = ["line"];
        if (spot) classes.push(spot.has(i + 1) ? "spot" : "dim");
        if (label == null) classes.push("sep");
        const ln = gutter
          ? `<span class="ln" aria-hidden="true">${label == null ? "⋮" : label}</span>`
          : "";
        // An empty line still needs a line box.
        return `<span class="${classes.join(" ")}">${ln}<span class="lc">${html || " "}</span></span>`;
      })
      .join("");
  }

  // Fade masks. A linear ramp shows a visible edge where it reaches full
  // opacity, so the ramp follows smoothstep instead: it starts and finishes
  // flat, and the code dissolves with no edge at either end. Positions scale
  // with --fade-size.
  const FADE_MASKS = (() => {
    const STEPS = 12;
    const ramp = Array.from({ length: STEPS + 1 }, (_, i) => {
      const t = i / STEPS;
      return { t, alpha: +(t * t * (3 - 2 * t)).toFixed(3) };
    });
    const fromStart = ramp.map(
      ({ t, alpha }) => `rgba(0, 0, 0, ${alpha}) calc(var(--fade-size) * ${t.toFixed(3)})`,
    );
    const fromEnd = ramp
      .slice()
      .reverse()
      .map(
        ({ t, alpha }) =>
          `rgba(0, 0, 0, ${alpha}) calc(100% - var(--fade-size) * ${t.toFixed(3)})`,
      );
    return {
      top: `linear-gradient(to bottom, ${fromStart.join(", ")})`,
      bottom: `linear-gradient(to top, ${fromStart.join(", ")})`,
      both: `linear-gradient(to bottom, ${[...fromStart, ...fromEnd].join(", ")})`,
    };
  })();

  // Attributes that change only how a loaded snippet is drawn — no re-fetch.
  // All but `spotlight` can also be set on an enclosing <snippet-provider>.
  const DISPLAY_ATTRIBUTES = ["no-header", "fade", "line-numbers", "spotlight"];

  class SnippetViewer extends HTMLElement {
    static get observedAttributes() {
      return ["snippet", "snippet-host", "source", "theme", ...DISPLAY_ATTRIBUTES];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._rendered = false;
      this._currentCode = "";
      this._entry = null;
      this._paintToken = 0;
    }

    connectedCallback() {
      this.render();
      this._rendered = true;
      this.loadSnippet();
    }

    attributeChangedCallback(name, oldValue, newValue) {
      // Only react to changes after initial render
      if (!this._rendered || oldValue === newValue) return;

      if (name === "theme") {
        // A theme change only swaps the stylesheet link — re-render the shadow
        // DOM and re-highlight the current code, no re-fetch needed.
        this.render();
        if (this._entry) {
          this.renderCode(this._entry);
        } else {
          this.loadSnippet();
        }
      } else if (DISPLAY_ATTRIBUTES.includes(name)) {
        this.refreshDisplay();
      } else {
        this.loadSnippet();
      }
    }

    // Redraw the loaded snippet after a display option changed (here or on the
    // enclosing provider). A load still in flight picks the options up itself.
    refreshDisplay() {
      if (this._rendered && this._entry) this.renderCode(this._entry);
    }

    // A display option: the viewer's own attribute wins, then the nearest
    // <snippet-provider>'s. null when neither sets it.
    _option(name) {
      if (this.hasAttribute(name)) return this.getAttribute(name);
      const provider = this.closest("snippet-provider");
      if (provider && provider.hasAttribute(name)) return provider.getAttribute(name);
      return null;
    }

    // "both" | "top" | "bottom", or null for no fade. A bare `fade` is "both";
    // `fade="none"` lets a viewer opt out of a provider's fade.
    get fade() {
      const value = this._option("fade");
      if (value == null) return null;
      const v = value.trim().toLowerCase();
      if (v === "top" || v === "bottom") return v;
      if (v === "none" || v === "false" || v === "off") return null;
      return "both";
    }

    // The header is hidden by `no-header`, and always under a fade: a header on
    // a faded block would sit there as an island.
    get headerHidden() {
      if (this.fade) return true;
      const value = this._option("no-header");
      return value != null && value.trim().toLowerCase() !== "false";
    }

    // "snippet" (1..n, the default) | "file" (source line numbers) | "none".
    get lineNumbers() {
      const v = (this._option("line-numbers") || "").trim().toLowerCase();
      return v === "file" || v === "none" ? v : "snippet";
    }

    // Spotlit line ranges: the viewer's `spotlight` attribute (line ranges,
    // names from the entry's `spotlights`, or both) overrides the extractor's
    // default; `spotlight="none"` turns it off.
    _spotlightFor(entry) {
      if (this.hasAttribute("spotlight")) {
        return spotlightRanges(this.getAttribute("spotlight"), entry);
      }
      return entry.spotlight;
    }

    get snippet() {
      return this.getAttribute("snippet") || "";
    }

    get snippetHost() {
      return this.getAttribute("snippet-host") || getDefaultHost() || "";
    }

    get source() {
      return this.getAttribute("source") || "";
    }

    // Per-element theme wins; falls back to the global/meta-tag theme.
    get theme() {
      return this.getAttribute("theme") || getTheme();
    }

    async loadSnippet() {
      // Ensure shadow DOM is ready
      if (!this._rendered) {
        return;
      }

      const { snippet, source, snippetHost } = this;

      // A viewer is configured if it has a snippet and either a named source or
      // a host (its own, a provider-supplied one, or the global default).
      if (!snippet || (!source && !snippetHost)) {
        this.renderError("Missing snippet, plus a source or snippet-host");
        return;
      }

      try {
        this.renderLoading();

        const url = await resolveSnippetUrl({ source, host: snippetHost });
        if (!url) {
          this.renderError("Could not resolve a snippets URL");
          return;
        }

        const snippetData = await fetchSnippetsByUrl(url);
        const value = snippetData[snippet];

        if (value === undefined) {
          this.renderError(`Snippet "${snippet}" not found`);
          return;
        }
        const entry = normalizeEntry(value);
        if (!entry) {
          this.renderError(`Snippet "${snippet}" is not a code string or { code } entry`);
          return;
        }

        this._entry = entry;
        this._currentCode = entry.code;
        this.renderCode(entry);
      } catch (error) {
        this.renderError(`Failed to load snippet: ${error.message}`);
      }
    }

    async copyToClipboard() {
      try {
        await navigator.clipboard.writeText(this._currentCode);
        
        // Show feedback
        if (this._els?.copyButton) {
          const button = this._els.copyButton;
          const originalText = button.innerHTML;
          button.innerHTML = `
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M13.5 4L6 11.5L2.5 8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          `;
          button.classList.add("copied");
          
          setTimeout(() => {
            button.innerHTML = originalText;
            button.classList.remove("copied");
          }, 2000);
        }
      } catch (err) {
        console.error("Failed to copy code:", err);
      }
    }

    render() {
      const theme = this.theme;

      // A theme value is either a bare Prism theme name (resolved against the
      // CDN) or a full/root-relative stylesheet URL for a custom theme. One
      // field, like snippet-host — no separate registry or theme-url attribute.
      const themeUrl =
        /^(https?:)?\/\//.test(theme) || theme.startsWith("/")
          ? theme
          : `${PRISM_CDN}/themes/prism-${theme}.min.css`;

      this.shadowRoot.innerHTML = `
        <link rel="stylesheet" href="${themeUrl}">
        <style>
          :host {
            display: block;
            font-family: monospace;
          }

          .container {
            border: 1px solid #e1e4e8;
            border-radius: 6px;
            overflow: hidden;
            position: relative;
          }

          .header {
            background: #f6f8fa;
            padding: 8px 12px;
            border-bottom: 1px solid #e1e4e8;
            font-size: 12px;
            color: #586069;
            display: flex;
            justify-content: space-between;
            align-items: center;
          }

          .copy-button {
            background: transparent;
            border: 1px solid #d1d5db;
            border-radius: 4px;
            padding: 4px;
            cursor: pointer;
            color: #586069;
            font-size: 12px;
            display: flex;
            align-items: center;
            gap: 4px;
            transition: all 0.2s ease;
          }

          .copy-button:hover {
            background: #ffffff;
            border-color: #9ca3af;
            color: #24292e;
          }

          .copy-button:active {
            background: #f3f4f6;
          }

          .copy-button.copied {
            color: #22863a;
            border-color: #22863a;
          }

          /* Header hidden: the copy button floats in the corner, shown on hover. */
          .container.headerless .header {
            position: absolute;
            top: 6px;
            right: 6px;
            z-index: 1;
            padding: 0;
            border: 0;
            background: transparent;
          }

          .container.headerless .filename {
            display: none;
          }

          .container.headerless .copy-button {
            background: rgba(246, 248, 250, 0.92);
            opacity: 0;
            transition: opacity 0.15s ease;
          }

          .container.headerless:hover .copy-button,
          .container.headerless .copy-button:focus-visible,
          .container.headerless .copy-button.copied {
            opacity: 1;
          }

          /* Fade: the code dissolves into the page at the top and/or bottom, so
             the box edges go too. A mask (not an overlay) works on any theme. */
          .container.fade {
            border: 0;
            border-radius: 0;
          }

          .container.fade {
            /* Wide enough to read as text running on past the edge, capped so a
               short snippet isn't mostly fade. */
            --fade-size: var(--snippet-fade-size, min(7em, 30%));
          }

          .container.fade-both {
            --fade-mask: ${FADE_MASKS.both};
          }

          .container.fade-top {
            --fade-mask: ${FADE_MASKS.top};
          }

          .container.fade-bottom {
            --fade-mask: ${FADE_MASKS.bottom};
          }

          .container.fade .code-wrapper {
            -webkit-mask-image: var(--fade-mask);
            mask-image: var(--fade-mask);
          }

          .code-wrapper {
            overflow-x: auto;
          }

          pre {
            margin: 0 !important;
            overflow-x: auto;
          }

          code {
            font-family: 'Fira Code', 'Consolas', 'Monaco', monospace;
            font-size: 14px;
            white-space: pre;
          }

          /* Pin the metrics themes vary, so every line is the same height. */
          pre[class*="language-"],
          code[class*="language-"] {
            font-size: 14px;
            line-height: 1.5;
          }

          code[class*="language-"] {
            display: block;
          }

          .line {
            display: flex;
          }

          .lc {
            flex: 1 0 auto;
          }

          .ln {
            flex: none;
            width: var(--ln-width, 2ch);
            padding-right: 0.8em;
            margin-right: 0.8em;
            border-right: 1px solid currentColor;
            text-align: right;
            opacity: 0.45;
            user-select: none;
            -webkit-user-select: none;
          }

          .line.sep .ln {
            text-align: center;
          }

          .line.dim {
            opacity: var(--snippet-dim-opacity, 0.35);
          }

          .line.spot .ln {
            opacity: 0.8;
          }

          .error {
            color: #cb2431;
            background: #ffeef0;
            padding: 16px;
          }

          .loading {
            color: #586069;
            padding: 16px;
          }
        </style>
        <div class="container">
          <div class="header">
            <span class="filename"></span>
            <button class="copy-button" title="Copy code">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M10.5 3.5H12.5C13.0523 3.5 13.5 3.94772 13.5 4.5V13.5C13.5 14.0523 13.0523 14.5 12.5 14.5H5.5C4.94772 14.5 4.5 14.0523 4.5 13.5V12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                <rect x="2.5" y="1.5" width="8" height="10" rx="1" stroke="currentColor" stroke-width="1.5"/>
              </svg>
            </button>
          </div>
          <div class="code-wrapper">
            <pre><code></code></pre>
          </div>
        </div>
      `;

      // Cache all element references once
      this._els = {
        container: this.shadowRoot.querySelector(".container"),
        header: this.shadowRoot.querySelector(".header"),
        filename: this.shadowRoot.querySelector(".filename"),
        code: this.shadowRoot.querySelector("code"),
        pre: this.shadowRoot.querySelector("pre"),
        codeWrapper: this.shadowRoot.querySelector(".code-wrapper"),
        copyButton: this.shadowRoot.querySelector(".copy-button"),
      };

      // Add click handler to copy button
      this._els.copyButton?.addEventListener("click", () => this.copyToClipboard());
    }

    // Container classes for the header and fade options.
    _applyLayout() {
      const { container } = this._els;
      const fade = this.fade;
      container.classList.toggle("headerless", this.headerHidden);
      container.classList.toggle("fade", !!fade);
      for (const side of ["both", "top", "bottom"]) {
        container.classList.toggle(`fade-${side}`, fade === side);
      }
    }

    async renderCode(entry) {
      if (!this._els) this.render();
      const token = ++this._paintToken;
      const { filename, code: codeElement, pre, copyButton } = this._els;
      const { code } = entry;

      // Extract filename from snippet key (e.g., "counter-model@counter-model.ts" -> "counter-model.ts")
      const filenameText = this.snippet.includes("@")
        ? this.snippet.split("@")[1]
        : this.snippet;

      // Detect language from file extension
      const ext = filenameText.split(".").pop()?.toLowerCase() || "";
      const language = languageMap[ext] || "javascript";

      filename.textContent = filenameText;
      this._applyLayout();

      const plain = codeLines(code);
      const mode = this.lineNumbers;
      const labels = lineLabels(entry, mode, plain.length);
      const digits = Math.max(1, ...labels.map((n) => (n == null ? 1 : String(n).length)));
      const rowOptions = {
        labels,
        spot: spotlightSet(this._spotlightFor(entry)),
        gutter: mode !== "none",
      };
      const paint = (lineHtmls) => {
        codeElement.innerHTML = renderRows(lineHtmls, rowOptions);
      };

      // Plain text first, so the snippet shows before Prism has loaded.
      pre.className = `language-${language}`;
      codeElement.className = `language-${language}`;
      codeElement.style.setProperty("--ln-width", `${digits}ch`);
      paint(plain.map(escapeHtml));

      // Show copy button
      if (copyButton) {
        copyButton.style.display = "flex";
      }

      // Try to use Prism for syntax highlighting
      try {
        const Prism = await loadPrism();
        // A newer render (another snippet, a changed option) owns the element now.
        if (token !== this._paintToken) return;
        const html = highlightToHtml(Prism, code, language, filenameText);
        if (html != null) paint(splitHighlightedLines(html).slice(0, plain.length));
      } catch {
        // Fallback to plain text if Prism fails (already painted above)
      }
    }

    renderError(message) {
      if (!this._els) this.render();
      this._paintToken++;
      this._entry = null;
      this._applyLayout();
      const { filename, code: codeElement, pre, copyButton } = this._els;

      filename.textContent = "Error";
      // Update code element without destroying the structure
      codeElement.textContent = message;
      codeElement.className = "";
      pre.className = "error";
      
      // Hide copy button on error
      if (copyButton) {
        copyButton.style.display = "none";
      }
    }

    renderLoading() {
      if (!this._els) this.render();
      this._paintToken++;
      this._entry = null;
      this._applyLayout();
      const { filename, code: codeElement, pre, copyButton } = this._els;

      filename.textContent = "Loading...";
      
      // Update code element without destroying the structure
      codeElement.textContent = "Loading snippet...";
      codeElement.className = "";
      pre.className = "loading";
      
      // Hide copy button while loading
      if (copyButton) {
        copyButton.style.display = "none";
      }
    }
  }

  /**
   * SnippetProvider Web Component
   *
   * Pre-fetches snippets.json and provides it to all child snippet-viewer elements.
   * This ensures only one fetch regardless of how many snippet-viewers are nested inside.
   */
  class SnippetProvider extends HTMLElement {
    static get observedAttributes() {
      return ["snippet-host", "source", ...DISPLAY_ATTRIBUTES];
    }

    constructor() {
      super();
      this._snippets = null;
      this._error = null;
      this._loading = true;
    }

    get snippetHost() {
      return this.getAttribute("snippet-host") || "";
    }

    get source() {
      return this.getAttribute("source") || "";
    }

    get snippets() {
      return this._snippets;
    }

    get loading() {
      return this._loading;
    }

    get error() {
      return this._error;
    }

    async connectedCallback() {
      await this.prefetch();
    }

    attributeChangedCallback(name, oldValue, newValue) {
      if (oldValue === newValue) return;
      if (name === "snippet-host" || name === "source") {
        this.prefetch();
      } else if (DISPLAY_ATTRIBUTES.includes(name)) {
        // Viewers read display options from their provider at render time.
        this.querySelectorAll("snippet-viewer").forEach((v) => v.refreshDisplay?.());
      }
    }

    async prefetch() {
      const { source, snippetHost: host } = this;

      if (!source && !host) {
        this._error = "Missing source or snippet-host attribute on provider";
        this._loading = false;
        return;
      }

      try {
        this._loading = true;
        this._error = null;

        const url = await resolveSnippetUrl({ source, host });
        if (!url) {
          throw new Error("Could not resolve a snippets URL");
        }

        // Shared, URL-keyed cache + in-flight dedup (same as the viewer).
        this._snippets = await fetchSnippetsByUrl(url);

        this._loading = false;
        this.notifyChildren();
      } catch (err) {
        this._error = err.message;
        this._loading = false;
        this.notifyChildren();
      }
    }

    notifyChildren() {
      // Dispatch event for any snippet-viewers that are listening
      this.dispatchEvent(
        new CustomEvent("snippets-loaded", {
          bubbles: false,
          detail: { snippets: this._snippets, error: this._error },
        })
      );

      // Push this provider's source/host down to child viewers that don't carry
      // their own. A viewer with an explicit source or snippet-host is left
      // alone, so a single viewer can opt into a different source mid-subtree.
      const viewers = this.querySelectorAll("snippet-viewer");
      viewers.forEach((viewer) => {
        if (viewer.hasAttribute("source") || viewer.hasAttribute("snippet-host")) {
          return;
        }
        if (this.source) {
          viewer.setAttribute("source", this.source);
        } else {
          viewer.setAttribute("snippet-host", this.snippetHost);
        }
      });
    }
  }

  // Register custom elements
  customElements.define("snippet-viewer", SnippetViewer);
  customElements.define("snippet-provider", SnippetProvider);

  // Expose to global scope for WordPress and CDN usage
  global.SnippetViewer = SnippetViewer;
  global.SnippetViewer.setDefaultHost = setDefaultHost;
  global.SnippetViewer.setTheme = setTheme;
  global.SnippetViewer.setSource = setSource;
  global.SnippetViewer.setSources = setSources;
  // Exposed so a page can warm the Prism cache ahead of first render, and so
  // the loader can be tested outside a browser.
  global.SnippetViewer.loadPrism = loadPrism;
  global.SnippetViewer.highlightToHtml = highlightToHtml;
  // Pure helpers behind the per-line renderer, exposed for tests.
  global.SnippetViewer.normalizeEntry = normalizeEntry;
  global.SnippetViewer.splitHighlightedLines = splitHighlightedLines;
  global.SnippetViewer.lineLabels = lineLabels;
  global.SnippetViewer.parseLineRanges = parseLineRanges;
  global.SnippetViewer.spotlightRanges = spotlightRanges;
  global.SnippetViewer.spotlightSet = spotlightSet;
  global.SnippetViewer.renderRows = renderRows;
  global.SnippetViewer.languageMap = languageMap;
  global.SnippetProvider = SnippetProvider;
  global.snippetCache = snippetCache;
})(typeof window !== "undefined" ? window : this);