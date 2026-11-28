// Unit tests for the snippet extractor. Run with: node --test
//
// These drive extractFromSource() directly (no filesystem) so each case is a
// small, readable source string paired with its expected snippet output. The
// suite covers every documented marker use case across JS/TS/TSX, Java,
// C/C++/Arduino and XML, plus regression tests for the annotation/`modifiers`
// extraction bug.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

import { extractFromSource } from "./extractSnippets.mjs";

const here = path.dirname(url.fileURLToPath(import.meta.url));

// Extract a single source string and return the full entries map
// ({ code, lines, spotlight? } per key).
function extractEntries(source, ext, basename = `Fixture${ext}`) {
  return extractFromSource(source, ext, {}, basename);
}

// Extract a single source string and return the snippets map as key -> code.
function extract(source, ext, basename = `Fixture${ext}`) {
  return Object.fromEntries(
    Object.entries(extractEntries(source, ext, basename)).map(([k, v]) => [k, v.code]),
  );
}

// Convenience: the sole snippet value, asserting exactly one was produced.
function only(source, ext, basename) {
  const snippets = extract(source, ext, basename);
  const keys = Object.keys(snippets);
  assert.equal(keys.length, 1, `expected exactly one snippet, got: ${keys.join(", ")}`);
  return snippets[keys[0]];
}

// ---------------------------------------------------------------------------
// Keying
// ---------------------------------------------------------------------------
test("keys snippets as <name>@<basename>", () => {
  const snippets = extract(`// extract-code widget\nconst a = 1;\n`, ".ts", "Thing.ts");
  assert.deepEqual(Object.keys(snippets), ["widget@Thing.ts"]);
});

test("the same name in two files does not collide", () => {
  const snippets = {};
  extractFromSource(`// extract-code dup\nconst a = 1;\n`, ".ts", snippets, "A.ts");
  extractFromSource(`// extract-code dup\nconst b = 2;\n`, ".ts", snippets, "B.ts");
  assert.deepEqual(Object.keys(snippets).sort(), ["dup@A.ts", "dup@B.ts"]);
});

test("a marker with no name is skipped", () => {
  const snippets = extract(`// extract-code\nconst a = 1;\n`, ".ts");
  assert.deepEqual(snippets, {});
});

test("prose that merely mentions extract-code is not a marker", () => {
  const src = [
    `// extract-code real`,
    `const a = 1;`,
    `// this snippet ends at \`extract-code end\`, see the docs`,
    `const b = 2;`,
    ``,
  ].join("\n");
  assert.deepEqual(Object.keys(extract(src, ".ts")), ["real@Fixture.ts"]);
});

// ---------------------------------------------------------------------------
// JavaScript / TypeScript
// ---------------------------------------------------------------------------
test("TS: extracts a plain statement", () => {
  const src = `// extract-code decl\nexport const MODEL = "m";\n`;
  assert.equal(only(src, ".ts"), `export const MODEL = "m";`);
});

test("TS: extracts an interface", () => {
  const src = [
    `// extract-code props`,
    `export interface Props {`,
    `  initial?: number;`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ts"), `export interface Props {\n  initial?: number;\n}`);
});

test("TS: a class marker keeps stacked decorators and its whole body", () => {
  const src = [
    `// extract-code model`,
    `@kosModel()`,
    `@kosLoggerAware()`,
    `export class Impl {`,
    `  id = "1";`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".ts");
  assert.match(out, /^@kosModel\(\)/);
  assert.match(out, /@kosLoggerAware\(\)/);
  assert.match(out, /export class Impl/);
  assert.match(out, /id = "1";/);
});

test("TS: a decorated method marker includes the decorator", () => {
  const src = [
    `class C {`,
    `  // extract-code m`,
    `  @kosFuture()`,
    `  async start() {`,
    `    return 1;`,
    `  }`,
    `}`,
    ``,
  ].join("\n");
  // Re-indented to column 0.
  assert.equal(
    only(src, ".ts"),
    `@kosFuture()\nasync start() {\n  return 1;\n}`,
  );
});

test("TS: a getter property marker", () => {
  const src = [
    `class C {`,
    `  // extract-code p`,
    `  get progress() {`,
    `    return 1;`,
    `  }`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ts"), `get progress() {\n  return 1;\n}`);
});

test("TSX: extracts a function component", () => {
  const src = [
    `// extract-code cmp`,
    `export function Counter() {`,
    `  return <button>hi</button>;`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".tsx"), `export function Counter() {\n  return <button>hi</button>;\n}`);
});

// ---------------------------------------------------------------------------
// Whole-file mode (import trigger)
// ---------------------------------------------------------------------------
test("TS: a marker on an import emits the whole file", () => {
  const src = [
    `// extract-code whole`,
    `import { x } from "./x";`,
    ``,
    `export const y = x + 1;`,
    ``,
  ].join("\n");
  const out = only(src, ".ts");
  assert.equal(out, `import { x } from "./x";\n\nexport const y = x + 1;\n`);
  assert.doesNotMatch(out, /extract-code/);
});

// ---------------------------------------------------------------------------
// Java
// ---------------------------------------------------------------------------
test("Java: an annotated class keeps its annotation", () => {
  const src = [
    `package p;`,
    ``,
    `// extract-code svc`,
    `@Service`,
    `public class WidgetService {`,
    `    public String render() { return ""; }`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".java");
  assert.match(out, /^@Service\npublic class WidgetService/);
  assert.match(out, /render\(\)/);
});

test("Java: an annotated field, with trailing semicolon", () => {
  const src = [
    `public class C {`,
    `    // extract-code f`,
    `    @Autowired`,
    `    private Repo repository;`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".java"), `@Autowired\nprivate Repo repository;`);
});

test("Java: an annotated method", () => {
  const src = [
    `public class C {`,
    `    // extract-code m`,
    `    @GetMapping("/w")`,
    `    public String describe() {`,
    `        return "x";`,
    `    }`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(
    only(src, ".java"),
    `@GetMapping("/w")\npublic String describe() {\n    return "x";\n}`,
  );
});

// ---------------------------------------------------------------------------
// C / C++ / Arduino
// ---------------------------------------------------------------------------
test("C: extracts a function", () => {
  const src = [
    `#include <stdio.h>`,
    ``,
    `// extract-code fn`,
    `int add(int a, int b) {`,
    `  return a + b;`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".c"), `int add(int a, int b) {\n  return a + b;\n}`);
});

test("C: a typedef'd struct keeps its trailing semicolon", () => {
  const src = [
    `// extract-code s`,
    `typedef struct {`,
    `  int id;`,
    `} Thing;`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".c"), `typedef struct {\n  int id;\n} Thing;`);
});

test("C: a marker on #include emits the whole file", () => {
  const src = [
    `// extract-code whole`,
    `#include <stdio.h>`,
    ``,
    `int main(void) { return 0; }`,
    ``,
  ].join("\n");
  const out = only(src, ".c");
  assert.match(out, /#include <stdio\.h>/);
  assert.match(out, /int main/);
  assert.doesNotMatch(out, /extract-code/);
});

test("C++: a class marker swallows the trailing semicolon", () => {
  const src = [
    `// extract-code cls`,
    `class Widget {`,
    ` public:`,
    `  int size() const { return 1; }`,
    `};`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".cpp"), `class Widget {\n public:\n  int size() const { return 1; }\n};`);
});

test("C++: ignore strips a member from an enclosing class snippet", () => {
  const src = [
    `// extract-code cls`,
    `class C {`,
    ` public:`,
    `  int keep = 1;`,
    `  // extract-code ignore`,
    `  const char* secret = "sk-do-not-leak";`,
    `};`,
    ``,
  ].join("\n");
  const out = only(src, ".cpp");
  assert.doesNotMatch(out, /sk-do-not-leak/);
  assert.match(out, /keep = 1;/);
});

test("ino: extracts Arduino sketch functions via the C++ grammar", () => {
  const src = [
    `#include <Arduino.h>`,
    ``,
    `// extract-code setup`,
    `void setup() {`,
    `  Serial.begin(9600);`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ino", "Blink.ino"), `void setup() {\n  Serial.begin(9600);\n}`);
});

// ---------------------------------------------------------------------------
// XML (markers are <!-- extract-code ... --> comments)
// ---------------------------------------------------------------------------
const POM_HEAD = [`<?xml version="1.0" encoding="UTF-8"?>`, `<project>`];

test("XML: extracts an element, re-indented to column 0", () => {
  const src = [
    ...POM_HEAD,
    `  <!-- extract-code coords -->`,
    `  <parent>`,
    `    <groupId>com.example</groupId>`,
    `  </parent>`,
    `</project>`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".xml", "pom.xml"), `<parent>\n  <groupId>com.example</groupId>\n</parent>`);
});

test("XML: keys snippets with the xml basename", () => {
  const src = [...POM_HEAD, `  <!-- extract-code v -->`, `  <version>1.0</version>`, `</project>`, ``].join("\n");
  assert.deepEqual(extract(src, ".xml", "pom.xml"), { "v@pom.xml": `<version>1.0</version>` });
});

test("XML: a marker on the root element captures the root element", () => {
  const src = [`<?xml version="1.0"?>`, `<!-- extract-code all -->`, `<project>`, `  <a/>`, `</project>`, ``].join("\n");
  assert.equal(only(src, ".xml"), `<project>\n  <a/>\n</project>`);
});

test("XML: a nested marker does not truncate the enclosing element", () => {
  const src = [
    ...POM_HEAD,
    `  <!-- extract-code deps -->`,
    `  <dependencies>`,
    `    <!-- extract-code junit -->`,
    `    <dependency>`,
    `      <artifactId>junit</artifactId>`,
    `    </dependency>`,
    `  </dependencies>`,
    `</project>`,
    ``,
  ].join("\n");
  const snippets = extract(src, ".xml", "pom.xml");
  assert.equal(
    snippets["deps@pom.xml"],
    `<dependencies>\n  <dependency>\n    <artifactId>junit</artifactId>\n  </dependency>\n</dependencies>`,
  );
  assert.equal(snippets["junit@pom.xml"], `<dependency>\n  <artifactId>junit</artifactId>\n</dependency>`);
});

test("XML: ignore strips an element from an enclosing snippet", () => {
  const src = [
    ...POM_HEAD,
    `  <!-- extract-code deps -->`,
    `  <dependencies>`,
    `    <dependency><artifactId>keep</artifactId></dependency>`,
    `    <!-- extract-code ignore -->`,
    `    <dependency><artifactId>sk-do-not-leak</artifactId></dependency>`,
    `  </dependencies>`,
    `</project>`,
    ``,
  ].join("\n");
  const out = only(src, ".xml", "pom.xml");
  assert.doesNotMatch(out, /sk-do-not-leak/);
  assert.doesNotMatch(out, /extract-code/);
  assert.match(out, /<artifactId>keep<\/artifactId>/);
});

test("XML: block ignore strips a run of sibling elements", () => {
  const src = [
    ...POM_HEAD,
    `  <!-- extract-code props -->`,
    `  <properties>`,
    `    <java.version>21</java.version>`,
    `    <!-- extract-code ignore start -->`,
    `    <secret>sk-do-not-leak</secret>`,
    `    <other>x</other>`,
    `    <!-- extract-code ignore end -->`,
    `  </properties>`,
    `</project>`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".xml", "pom.xml"), `<properties>\n  <java.version>21</java.version>\n</properties>`);
});

test("XML: a terminator groups a run of sibling elements", () => {
  const src = [
    ...POM_HEAD,
    `  <!-- extract-code coords -->`,
    `  <groupId>com.example</groupId>`,
    `  <artifactId>widget</artifactId>`,
    `  <!-- extract-code end coords -->`,
    `  <version>1.0</version>`,
    `</project>`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".xml", "pom.xml"), `<groupId>com.example</groupId>\n<artifactId>widget</artifactId>`);
});

test("XML: prose in a comment that mentions extract-code is not a marker", () => {
  const src = [...POM_HEAD, `  <!-- see extract-code docs -->`, `  <a/>`, `</project>`, ``].join("\n");
  assert.deepEqual(extract(src, ".xml"), {});
});

test("XML: .xsd, .xsl and .xslt use the XML grammar", () => {
  for (const ext of [".xsd", ".xsl", ".xslt"]) {
    const src = [`<root>`, `  <!-- extract-code n -->`, `  <a/>`, `</root>`, ``].join("\n");
    assert.equal(only(src, ext), `<a/>`, ext);
  }
});

// ---------------------------------------------------------------------------
// ignore marker
// ---------------------------------------------------------------------------
test("ignore strips the following node from an enclosing snippet", () => {
  const src = [
    `// extract-code cls`,
    `export class C {`,
    `  keep = 1;`,
    ``,
    `  // extract-code ignore`,
    `  private secret = "sk-do-not-leak";`,
    ``,
    `  method() { return this.keep; }`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".ts");
  assert.doesNotMatch(out, /sk-do-not-leak/);
  assert.match(out, /keep = 1;/);
  assert.match(out, /method\(\)/);
});

test("ignore does not emit a snippet of its own", () => {
  const src = [
    `// extract-code cls`,
    `export class C {`,
    `  // extract-code ignore`,
    `  private secret = "x";`,
    `  keep = 1;`,
    `}`,
    ``,
  ].join("\n");
  const snippets = extract(src, ".ts");
  assert.deepEqual(Object.keys(snippets), ["cls@Fixture.ts"]);
});

// ---------------------------------------------------------------------------
// No marker directive ever leaks into a rendered snippet
// ---------------------------------------------------------------------------
test("a container snippet does not embed its members' marker lines", () => {
  const src = [
    `// extract-code cls`,
    `export class C {`,
    `  // extract-code member`,
    `  method() { return 1; }`,
    `}`,
    ``,
  ].join("\n");
  const snippets = extract(src, ".ts");
  assert.doesNotMatch(snippets["cls@Fixture.ts"], /extract-code/);
  assert.equal(snippets["member@Fixture.ts"], `method() { return 1; }`);
});

// ---------------------------------------------------------------------------
// Regression: annotation / `modifiers` bug (reported by James Pringle)
//
// Markers stacked on annotations that decorate the SAME class used to (a) drop
// the class marker entirely — it was the last child of `modifiers`, so it had
// no next named sibling — and (b) make the first marker swallow the whole class
// plus the raw marker comment lines of the others.
// ---------------------------------------------------------------------------
const LISTENERS = [
  `package com.example;`,
  ``,
  `// extract-code listeners-s4`,
  `@ListenerPolicy(ListenerPolicy.Policy.NO_CALLBACK)`,
  ``,
  `// extract-code listeners-s5`,
  `@ListenerPolicies({`,
  `    @ListenerPolicy(value = ListenerPolicy.Policy.CALLBACK)`,
  `})`,
  ``,
  `// extract-code listeners-s3`,
  `public class AutosaveService implements DocumentListener {`,
  `    @Override`,
  `    public void onDocumentChanged(String c) {`,
  `        System.out.println(c);`,
  `    }`,
  `}`,
  ``,
].join("\n");

test("regression: all three stacked-annotation markers are emitted", () => {
  const snippets = extract(LISTENERS, ".java", "Listeners.java");
  assert.deepEqual(Object.keys(snippets).sort(), [
    "listeners-s3@Listeners.java",
    "listeners-s4@Listeners.java",
    "listeners-s5@Listeners.java",
  ]);
});

test("regression: a marker on a single annotation captures only that annotation", () => {
  const snippets = extract(LISTENERS, ".java", "Listeners.java");
  assert.equal(
    snippets["listeners-s4@Listeners.java"],
    `@ListenerPolicy(ListenerPolicy.Policy.NO_CALLBACK)`,
  );
});

test("regression: a marker on the class captures the class, not its annotations", () => {
  const snippets = extract(LISTENERS, ".java", "Listeners.java");
  const s3 = snippets["listeners-s3@Listeners.java"];
  assert.match(s3, /^public class AutosaveService/);
  assert.doesNotMatch(s3, /ListenerPolicy/);
});

test("regression: no snippet leaks a raw marker comment", () => {
  const snippets = extract(LISTENERS, ".java", "Listeners.java");
  for (const [key, value] of Object.entries(snippets)) {
    assert.doesNotMatch(value, /extract-code/, `${key} leaked a marker directive`);
  }
});

// ---------------------------------------------------------------------------
// Scoped ignore: `// extract-code ignore a, b` strips a node only from the
// named snippets, leaving it intact in every other snippet that encloses it.
// ---------------------------------------------------------------------------
test("scoped ignore strips only from the listed snippets", () => {
  const src = [
    `// extract-code full`,
    `// extract-code lite`,
    `export class C {`,
    `  keep = 1;`,
    ``,
    `  // extract-code ignore lite`,
    `  advanced() { return "adv"; }`,
    `}`,
    ``,
  ].join("\n");
  const snippets = extract(src, ".ts");
  assert.match(snippets["full@Fixture.ts"], /advanced\(\)/);
  assert.doesNotMatch(snippets["lite@Fixture.ts"], /advanced\(\)/);
});

test("scoped ignore accepts several names", () => {
  const src = [
    `// extract-code a`,
    `// extract-code b`,
    `// extract-code c`,
    `export class C {`,
    `  // extract-code ignore a, c`,
    `  secret() { return 1; }`,
    `  keep = 2;`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  assert.doesNotMatch(s["a@Fixture.ts"], /secret/);
  assert.match(s["b@Fixture.ts"], /secret/);
  assert.doesNotMatch(s["c@Fixture.ts"], /secret/);
});

test("un-scoped ignore still strips from every enclosing snippet", () => {
  const src = [
    `// extract-code a`,
    `// extract-code b`,
    `export class C {`,
    `  // extract-code ignore`,
    `  secret = "x";`,
    `  keep = 1;`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  assert.doesNotMatch(s["a@Fixture.ts"], /secret/);
  assert.doesNotMatch(s["b@Fixture.ts"], /secret/);
});

// ---------------------------------------------------------------------------
// A marker nested inside a construct must not truncate a snippet that covers
// the whole construct — the snippet keeps its closing brace. Regression: the
// body-node list missed C/C++ `compound_statement`, so any marker inside a C
// function body cut the enclosing snippet short.
// ---------------------------------------------------------------------------
test("C: a nested marker does not truncate the enclosing function", () => {
  const src = [
    `// extract-code full`,
    `void setup() {`,
    `  begin();`,
    ``,
    `  // extract-code inner`,
    `  logging();`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".c", "main.c");
  assert.equal(s["full@main.c"], `void setup() {\n  begin();\n\n  logging();\n}`);
  assert.equal(s["inner@main.c"], `logging();`);
});

test("ino: scoped ignores inside a sketch function keep the closing brace", () => {
  // The Serial/BLINK tutorial shape: three snippets share one setup(), each
  // hiding a different run of lines from itself.
  const src = [
    `// extract-code s4`,
    `// extract-code s5`,
    `// extract-code s8`,
    `void setup() {`,
    `  blink.setBoardType("kondra.arduino");`,
    ``,
    `  // extract-code ignore s4`,
    `  arduinoIfaceNum = blink.addIface("kondra.arduino", 1, handlers);`,
    ``,
    `  // extract-code ignore s4`,
    `  // extract-code ignore s5`,
    `  // extract-code ignore s8`,
    `  // extract-code s16`,
    `  blink.addLoggerIface("kondra.arduino", "1", cb);`,
    ``,
    `  // extract-code ignore s4`,
    `  // extract-code ignore s5`,
    `  Serial.begin(BLINK_BAUD);`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ino", "Blink.ino");
  for (const key of ["s4@Blink.ino", "s5@Blink.ino", "s8@Blink.ino"]) {
    assert.match(s[key], /^void setup\(\) \{/, `${key} lost its opening line`);
    assert.match(s[key], /\}$/, `${key} lost its closing brace`);
    assert.doesNotMatch(s[key], /extract-code/);
  }
  assert.doesNotMatch(s["s4@Blink.ino"], /addIface|addLoggerIface|Serial\.begin/);
  assert.match(s["s5@Blink.ino"], /addIface/);
  assert.doesNotMatch(s["s5@Blink.ino"], /addLoggerIface|Serial\.begin/);
  assert.match(s["s8@Blink.ino"], /addIface/);
  assert.match(s["s8@Blink.ino"], /Serial\.begin/);
  assert.doesNotMatch(s["s8@Blink.ino"], /addLoggerIface/);
  assert.equal(s["s16@Blink.ino"], `blink.addLoggerIface("kondra.arduino", "1", cb);`);
});

test("Java: a nested marker does not truncate the enclosing method", () => {
  const src = [
    `// extract-code full`,
    `public void run() {`,
    `    setUp();`,
    `    // extract-code inner`,
    `    work();`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".java", "C.java");
  assert.match(s["full@C.java"], /\}$/);
  assert.match(s["full@C.java"], /work\(\);/);
});

// ---------------------------------------------------------------------------
// Removing lines leaves no pile of blank ones behind.
// ---------------------------------------------------------------------------
test("consecutive ignores do not leave a run of blank lines", () => {
  const src = [
    `// extract-code fn`,
    `void setup() {`,
    `  keep();`,
    ``,
    `  // extract-code ignore`,
    `  dropA();`,
    ``,
    `  // extract-code ignore`,
    `  dropB();`,
    ``,
    `  // extract-code ignore`,
    `  dropC();`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".ino", "Blink.ino");
  assert.doesNotMatch(out, /drop/);
  assert.doesNotMatch(out, /\n[ \t]*\n[ \t]*\n/, "left a run of blank lines behind");
  assert.equal(out, `void setup() {\n  keep();\n\n}`);
});

test("a snippet that loses nothing keeps its blank lines verbatim", () => {
  const src = [
    `// extract-code fn`,
    `void setup() {`,
    `  a();`,
    ``,
    ``,
    `  b();`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ino", "Blink.ino"), `void setup() {\n  a();\n\n\n  b();\n}`);
});

// ---------------------------------------------------------------------------
// Additive snippets: one <name> reused on several markers in a file collects
// every marked piece, in source order, into a single snippet — for showing an
// include and a macro alongside the code that uses them.
// ---------------------------------------------------------------------------
test("a reused name concatenates its segments in source order", () => {
  const src = [
    `// extract-code wifi`,
    `#include <WiFi.h>`,
    ``,
    `// extract-code wifi`,
    `#define WIFI_SSID "net"`,
    ``,
    `static int retries = 0;`,
    ``,
    `// extract-code wifi`,
    `void connect() {`,
    `  WiFi.begin(WIFI_SSID);`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(
    only(src, ".ino", "Sketch.ino"),
    [
      `#include <WiFi.h>`,
      ``,
      `#define WIFI_SSID "net"`,
      ``,
      `void connect() {`,
      `  WiFi.begin(WIFI_SSID);`,
      `}`,
    ].join("\n"),
  );
});

test("segments skip the unmarked code between them", () => {
  const src = [
    `// extract-code parts`,
    `const first = 1;`,
    ``,
    `const NOT_IN_SNIPPET = "skipped";`,
    ``,
    `// extract-code parts`,
    `const second = 2;`,
    ``,
  ].join("\n");
  const out = only(src, ".ts");
  assert.equal(out, `const first = 1;\n\nconst second = 2;`);
  assert.doesNotMatch(out, /skipped/);
});

test("each segment can be grouped with its own terminator", () => {
  const src = [
    `// extract-code wifi`,
    `#include <WiFi.h>`,
    `#include <WiFiClient.h>`,
    `// extract-code end wifi`,
    `#include <stdio.h>`,
    ``,
    `// extract-code wifi`,
    `#define WIFI_SSID "net"`,
    `#define WIFI_PASS "pw"`,
    `// extract-code end wifi`,
    ``,
    `// extract-code wifi`,
    `void connect() { WiFi.begin(WIFI_SSID, WIFI_PASS); }`,
    ``,
  ].join("\n");
  assert.equal(
    only(src, ".c", "main.c"),
    [
      `#include <WiFi.h>`,
      `#include <WiFiClient.h>`,
      ``,
      `#define WIFI_SSID "net"`,
      `#define WIFI_PASS "pw"`,
      ``,
      `void connect() { WiFi.begin(WIFI_SSID, WIFI_PASS); }`,
    ].join("\n"),
  );
});

test("a terminator binds to its own segment, not an earlier one", () => {
  // Regression: segment 1 has no terminator of its own, so it must NOT run to
  // segment 2's `end` marker and duplicate what segment 2 already contributes.
  const src = [
    `// extract-code wifi`,
    `#include <WiFi.h>`,
    ``,
    `// extract-code wifi`,
    `#define WIFI_SSID "net"`,
    `#define WIFI_PASS "pw"`,
    `// extract-code end wifi`,
    ``,
    `// extract-code wifi`,
    `void connect() { WiFi.begin(WIFI_SSID, WIFI_PASS); }`,
    ``,
  ].join("\n");
  assert.equal(
    only(src, ".ino", "Sketch.ino"),
    [
      `#include <WiFi.h>`,
      ``,
      `#define WIFI_SSID "net"`,
      `#define WIFI_PASS "pw"`,
      ``,
      `void connect() { WiFi.begin(WIFI_SSID, WIFI_PASS); }`,
    ].join("\n"),
  );
});

test("an additive name does not trigger whole-file mode on an include segment", () => {
  const src = [
    `// extract-code pair`,
    `#include <WiFi.h>`,
    ``,
    `int secretHelper() { return 42; }`,
    ``,
    `// extract-code pair`,
    `void use() { WiFi.begin(); }`,
    ``,
  ].join("\n");
  const out = only(src, ".c", "main.c");
  assert.doesNotMatch(out, /secretHelper/);
  assert.equal(out, `#include <WiFi.h>\n\nvoid use() { WiFi.begin(); }`);
});

test("a single import marker still emits the whole file", () => {
  const src = [
    `// extract-code whole`,
    `import { a } from "./a";`,
    ``,
    `const other = 1;`,
    ``,
  ].join("\n");
  assert.match(only(src, ".ts"), /const other = 1;/);
});

test("additive segments each re-indent to column 0", () => {
  const src = [
    `class C {`,
    `  // extract-code bits`,
    `  a() { return 1; }`,
    ``,
    `  // extract-code bits`,
    `  b() { return 2; }`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ts"), `a() { return 1; }\n\nb() { return 2; }`);
});

test("ignore still applies inside each additive segment", () => {
  const src = [
    `// extract-code bits`,
    `function f() {`,
    `  keep1();`,
    `  // extract-code ignore`,
    `  const secret = "sk-do-not-leak";`,
    `}`,
    ``,
    `// extract-code bits`,
    `function g() {`,
    `  // extract-code ignore start`,
    `  hidden1();`,
    `  hidden2();`,
    `  // extract-code ignore end`,
    `  keep2();`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".ts");
  assert.doesNotMatch(out, /sk-do-not-leak|hidden/);
  assert.match(out, /keep1\(\);/);
  assert.match(out, /keep2\(\);/);
  assert.doesNotMatch(out, /extract-code/);
});

test("additive names stay independent of other snippets in the file", () => {
  const src = [
    `// extract-code bits`,
    `const a = 1;`,
    ``,
    `// extract-code solo`,
    `const b = 2;`,
    ``,
    `// extract-code bits`,
    `const c = 3;`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  assert.deepEqual(Object.keys(s).sort(), ["bits@Fixture.ts", "solo@Fixture.ts"]);
  assert.equal(s["bits@Fixture.ts"], `const a = 1;\n\nconst c = 3;`);
  assert.equal(s["solo@Fixture.ts"], `const b = 2;`);
});

test("Java: an additive name joins an import with the code that uses it", () => {
  const src = [
    `package com.example;`,
    ``,
    `// extract-code autosave`,
    `import com.example.Autosave;`,
    `// extract-code end autosave`,
    ``,
    `public class C {`,
    `  // extract-code autosave`,
    `  public void save() { new Autosave().run(); }`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(
    only(src, ".java", "C.java"),
    `import com.example.Autosave;\n\npublic void save() { new Autosave().run(); }`,
  );
});

// ---------------------------------------------------------------------------
// Block ignore: `ignore start` ... `ignore end` brackets a run of loose lines
// the AST wouldn't bundle into one node — the ignore-side counterpart of the
// `extract-code end <name>` terminator.
// ---------------------------------------------------------------------------
test("block ignore strips everything between start and end", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  keep1();`,
    `  // extract-code ignore start`,
    `  const secret = "sk-do-not-leak";`,
    `  boilerplate();`,
    `  more();`,
    `  // extract-code ignore end`,
    `  keep2();`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ts"), `function f() {\n  keep1();\n  keep2();\n}`);
});

test("C: block ignore strips an option-parsing preamble from a main() snippet", () => {
  const src = [
    `// extract-code arduino-s1`,
    `int main(int argc, char *argv[]) {`,
    `  // extract-code ignore start arduino-s1`,
    `  int console = 0;`,
    `  signed char c;`,
    `  while ((c = getopt(argc, argv, "hc:")) != -1) {`,
    `    switch (c) {`,
    `    case 'h':`,
    `      return usage();`,
    `    }`,
    `  }`,
    `  srand(time(NULL));`,
    `  // extract-code ignore end arduino-s1`,
    `  run();`,
    `  return 0;`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".c", "main.c");
  assert.equal(out, `int main(int argc, char *argv[]) {\n  run();\n  return 0;\n}`);
});

test("block ignore is scoped to the snippets it names", () => {
  const src = [
    `// extract-code full`,
    `// extract-code lite`,
    `function f() {`,
    `  keep();`,
    `  // extract-code ignore start lite`,
    `  detail1();`,
    `  detail2();`,
    `  // extract-code ignore end lite`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  assert.match(s["full@Fixture.ts"], /detail1\(\);\n  detail2\(\);/);
  assert.doesNotMatch(s["lite@Fixture.ts"], /detail/);
  assert.match(s["lite@Fixture.ts"], /keep\(\);/);
});

test("an un-scoped block ignore strips from every enclosing snippet", () => {
  const src = [
    `// extract-code a`,
    `// extract-code b`,
    `function f() {`,
    `  // extract-code ignore start`,
    `  secret1();`,
    `  secret2();`,
    `  // extract-code ignore end`,
    `  keep();`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  assert.doesNotMatch(s["a@Fixture.ts"], /secret/);
  assert.doesNotMatch(s["b@Fixture.ts"], /secret/);
});

test("block ignore markers never appear in output and mint no snippet", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code ignore start`,
    `  x();`,
    `  // extract-code ignore end`,
    `  keep();`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  assert.deepEqual(Object.keys(s), ["fn@Fixture.ts"]);
  assert.doesNotMatch(s["fn@Fixture.ts"], /extract-code/);
});

test("two block ignores in the same body are independent", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code ignore start`,
    `  drop1();`,
    `  // extract-code ignore end`,
    `  keep();`,
    `  // extract-code ignore start`,
    `  drop2();`,
    `  // extract-code ignore end`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ts"), `function f() {\n  keep();\n}`);
});

test("nested block ignores pair like brackets", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code ignore start outer`,
    `  a();`,
    `  // extract-code ignore start inner`,
    `  b();`,
    `  // extract-code ignore end inner`,
    `  c();`,
    `  // extract-code ignore end outer`,
    `  keep();`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  // Only `outer`/`inner` are scope names, so `fn` keeps everything...
  assert.match(s["fn@Fixture.ts"], /a\(\);/);
  assert.match(s["fn@Fixture.ts"], /keep\(\);/);
  assert.doesNotMatch(s["fn@Fixture.ts"], /extract-code/);
});

test("an unterminated block ignore runs to end of file", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  keep();`,
    `  // extract-code ignore start`,
    `  secret();`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".ts");
  assert.doesNotMatch(out, /secret/);
  assert.match(out, /keep\(\);/);
});

test("an orphan `ignore end` is skipped without dropping content", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  keep();`,
    `  // extract-code ignore end`,
    `  alsoKeep();`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".ts");
  assert.match(out, /keep\(\);/);
  assert.match(out, /alsoKeep\(\);/);
  assert.doesNotMatch(out, /extract-code/);
});

test("Java: block ignore strips a run of statements from a method snippet", () => {
  const src = [
    `public class C {`,
    `  // extract-code m`,
    `  public void m() {`,
    `    setup();`,
    `    // extract-code ignore start`,
    `    String token = "sk-do-not-leak";`,
    `    warmUp(token);`,
    `    // extract-code ignore end`,
    `    run();`,
    `  }`,
    `}`,
    ``,
  ].join("\n");
  const out = only(src, ".java", "C.java");
  assert.doesNotMatch(out, /sk-do-not-leak/);
  assert.match(out, /setup\(\);/);
  assert.match(out, /run\(\);/);
});

// ---------------------------------------------------------------------------
// Terminator: `// extract-code end <name>` bounds a snippet explicitly, so a
// run of loose sibling statements can be grouped under one marker.
// ---------------------------------------------------------------------------
test("terminator groups a run of statements", () => {
  const src = [
    `function f() {`,
    `  // extract-code pair`,
    `  a();`,
    `  b();`,
    `  // extract-code end pair`,
    `  c();`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ts"), `a();\nb();`);
});

test("two terminated groups in the same block stay separate", () => {
  const src = [
    `function f() {`,
    `  // extract-code s2`,
    `  set("k", "v");`,
    `  const val = get("k");`,
    `  // extract-code end s2`,
    ``,
    `  // extract-code s3`,
    `  const ns = new Ns();`,
    `  ns.set("k", "v");`,
    `  // extract-code end s3`,
    `}`,
    ``,
  ].join("\n");
  const s = extract(src, ".ts");
  assert.equal(s["s2@Fixture.ts"], `set("k", "v");\nconst val = get("k");`);
  assert.equal(s["s3@Fixture.ts"], `const ns = new Ns();\nns.set("k", "v");`);
});

test("a terminator line never appears in output", () => {
  const src = [
    `function f() {`,
    `  // extract-code g`,
    `  a();`,
    `  // extract-code end g`,
    `}`,
    ``,
  ].join("\n");
  assert.doesNotMatch(only(src, ".ts"), /extract-code/);
});

test("without a terminator the whole AST node is still captured", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  a();`,
    `  b();`,
    `}`,
    ``,
  ].join("\n");
  // No terminator -> falls back to the whole function, not one statement.
  assert.equal(only(src, ".ts"), `function f() {\n  a();\n  b();\n}`);
});

// ---------------------------------------------------------------------------
// A marker inside a block, with no terminator, captures a SINGLE statement.
// To group a run of sibling statements, add `// extract-code end <name>`
// (see the terminator tests above).
// ---------------------------------------------------------------------------
test("a block marker with no terminator captures only one statement", () => {
  const src = [
    `function f() {`,
    `  // extract-code pair`,
    `  a();`,
    `  b();`,
    `}`,
    ``,
  ].join("\n");
  assert.equal(only(src, ".ts"), `a();`);
});

// ---------------------------------------------------------------------------
// The committed smoke fixtures stay in sync with the extractor.
// ---------------------------------------------------------------------------
test("smoke fixtures produce the expected snippet set", () => {
  const dir = path.join(here, "..", ".github", "smoke-test", "fixtures");
  const snippets = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else extractFromSource(fs.readFileSync(p, "utf8"), path.extname(p), snippets, e.name);
    }
  };
  walk(dir);
  assert.deepEqual(
    Object.keys(snippets).sort(),
    [
      "c-function@sensor.c",
      "c-struct@sensor.c",
      "cpp-class@RingBuffer.cpp",
      "cpp-method@RingBuffer.cpp",
      "ino-loop@Blink.ino",
      "ino-setup@Blink.ino",
      "java-class@WidgetService.java",
      "java-method@WidgetMembers.java",
      "java-property@WidgetMembers.java",
      "pom-coordinates@pom.xml",
      "pom-dependencies@pom.xml",
      "pom-dependency@pom.xml",
      "react-component@Counter.tsx",
      "react-hook@Counter.tsx",
      "react-props@Counter.tsx",
      "ts-class@FuturesModel.ts",
      "ts-method@FuturesModel.ts",
      "ts-property@FuturesModel.ts",
    ],
  );
  // No snippet may carry a stray marker directive.
  for (const [key, { code }] of Object.entries(snippets)) {
    assert.doesNotMatch(code, /extract-code/, `${key} leaked a marker directive`);
  }
  // The planted secret must never survive the ignore marker.
  for (const { code } of Object.values(snippets)) {
    assert.doesNotMatch(code, /sk-do-not-leak/);
  }
});

// ---------------------------------------------------------------------------
// CLI entry-point detection (regression)
// ---------------------------------------------------------------------------
// Every test above imports the internals, so none of them exercised the
// `is this module the process entry point?` guard. That guard compared the
// as-invoked argv[1] against the realpath'd import.meta.url, so it was false
// whenever a symlink sat anywhere in the path — which is how npm installs every
// bin, and how macOS lays out /tmp. The CLI then exited 0 having done nothing.
// These tests spawn the CLI the way consumers actually reach it.
import os from "node:os";
import { spawnSync } from "node:child_process";

const cliPath = path.join(here, "extractSnippets.mjs");

function cliSandbox() {
  // os.tmpdir() on macOS is itself under a symlink (/var -> /private/var),
  // but we add an explicit one too so the test bites on every platform.
  const real = fs.mkdtempSync(path.join(os.tmpdir(), "snippet-cli-"));
  fs.mkdirSync(path.join(real, "src"));
  fs.writeFileSync(path.join(real, "src", "Thing.ts"), "// extract-code widget\nconst widget = 1;\n");
  return real;
}

function runCli(entry, cwd, args) {
  return spawnSync(process.execPath, [entry, ...args], { cwd, encoding: "utf8" });
}

function assertWroteSnippets(result, cwd, out) {
  assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  assert.match(result.stdout, /^extracted 1 snippet\(s\) from 1 file\(s\) -> /);
  const written = JSON.parse(fs.readFileSync(path.join(cwd, out), "utf8"));
  assert.deepEqual(written, { "widget@Thing.ts": { code: "const widget = 1;", lines: [[2, 1]] } });
}

test("CLI: runs when invoked through an npm-style bin symlink", () => {
  const dir = cliSandbox();
  const binDir = path.join(dir, "node_modules", ".bin");
  fs.mkdirSync(binDir, { recursive: true });
  const bin = path.join(binDir, "extract-snippets");
  fs.symlinkSync(cliPath, bin);
  assertWroteSnippets(runCli(bin, dir, ["--reset", "--snippetFile=out.json", "src"]), dir, "out.json");
});

test("CLI: runs when a parent directory of the script is a symlink", () => {
  const dir = cliSandbox();
  const link = path.join(dir, "linked-extractor");
  fs.symlinkSync(here, link, "dir");
  const viaLink = path.join(link, "extractSnippets.mjs");
  assert.notEqual(fs.realpathSync(viaLink), viaLink, "sandbox did not produce a symlinked path");
  assertWroteSnippets(runCli(viaLink, dir, ["--reset", "--snippetFile=out.json", "src"]), dir, "out.json");
});

test("CLI: runs when invoked by its plain path", () => {
  const dir = cliSandbox();
  assertWroteSnippets(runCli(cliPath, dir, ["--reset", "--snippetFile=out.json", "src"]), dir, "out.json");
});

test("CLI: fails loudly if --snippetFile is passed but the module is not the entry point", () => {
  const dir = cliSandbox();
  const wrapper = path.join(dir, "wrapper.mjs");
  fs.writeFileSync(wrapper, `await import(${JSON.stringify(url.pathToFileURL(cliPath).href)});\n`);
  const result = runCli(wrapper, dir, ["--reset", "--snippetFile=out.json", "src"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /was not the process entry point/);
  assert.equal(fs.existsSync(path.join(dir, "out.json")), false);
});

test("CLI: importing the module without CLI arguments stays silent", () => {
  const dir = cliSandbox();
  const wrapper = path.join(dir, "wrapper.mjs");
  fs.writeFileSync(
    wrapper,
    `const m = await import(${JSON.stringify(url.pathToFileURL(cliPath).href)});\nconsole.log(typeof m.main);\n`,
  );
  const result = runCli(wrapper, dir, []);
  assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  assert.equal(result.stdout.trim(), "function");
  assert.equal(result.stderr, "");
});

// ---------------------------------------------------------------------------
// Line metadata: every snippet records where its lines came from, as
// [firstSourceLine, count] runs ([null, 1] for an additive-segment separator).
// ---------------------------------------------------------------------------
function onlyEntry(source, ext, basename) {
  const entries = extractEntries(source, ext, basename);
  const keys = Object.keys(entries);
  assert.equal(keys.length, 1, `expected exactly one snippet, got: ${keys.join(", ")}`);
  return entries[keys[0]];
}

test("lines: a contiguous snippet is one run starting at its source line", () => {
  const src = [
    `const before = 0;`,
    ``,
    `// extract-code fn`,
    `function add(a, b) {`,
    `  return a + b;`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, `function add(a, b) {\n  return a + b;\n}`);
  assert.deepEqual(entry.lines, [[4, 3]]);
  assert.equal(entry.spotlight, undefined);
});

test("lines: an ignored block leaves a gap in the numbering", () => {
  const src = [
    `// extract-code fn`,         // 1
    `function run() {`,           // 2
    `  // extract-code ignore start`, // 3
    `  setup();`,                 // 4
    `  more();`,                  // 5
    `  // extract-code ignore end`,   // 6
    `  go();`,                    // 7
    `}`,                          // 8
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, `function run() {\n  go();\n}`);
  assert.deepEqual(entry.lines, [[2, 1], [7, 2]]);
});

test("lines: a member's marker line inside a container is skipped in the numbering", () => {
  const src = [
    `// extract-code cls`,    // 1
    `class A {`,              // 2
    `  // extract-code m`,    // 3
    `  m() { return 1; }`,    // 4
    `}`,                      // 5
    ``,
  ].join("\n");
  const entries = extractEntries(src, ".ts");
  assert.deepEqual(entries["cls@Fixture.ts"].lines, [[2, 1], [4, 2]]);
  assert.deepEqual(entries["m@Fixture.ts"].lines, [[4, 1]]);
});

test("lines: additive segments are joined by an unnumbered separator", () => {
  const src = [
    `// extract-code wifi`,       // 1
    `#include <WiFi.h>`,          // 2
    `#include <stdio.h>`,         // 3
    ``,                           // 4
    `// extract-code wifi`,       // 5
    `void connect() {`,           // 6
    `  begin();`,                 // 7
    `}`,                          // 8
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".c", "main.c");
  assert.equal(entry.code, `#include <WiFi.h>\n\nvoid connect() {\n  begin();\n}`);
  assert.deepEqual(entry.lines, [[2, 1], [null, 1], [6, 3]]);
});

test("lines: a whole-file snippet numbers every kept line of the file", () => {
  const src = [
    `// extract-code all`,        // 1
    `import { a } from "a";`,     // 2
    `const b = a;`,               // 3
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, `import { a } from "a";\nconst b = a;\n`);
  assert.deepEqual(entry.lines, [[2, 2]]);
});

test("lines: the run count always matches the snippet's line count", () => {
  const snippets = {};
  const dir = path.join(here, "..", ".github", "smoke-test", "fixtures");
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else extractFromSource(fs.readFileSync(p, "utf8"), path.extname(p), snippets, e.name);
    }
  };
  walk(dir);
  for (const [key, { code, lines }] of Object.entries(snippets)) {
    const count = code.replace(/\n$/, "").split("\n").length;
    const total = lines.reduce((sum, [, n]) => sum + n, 0);
    assert.equal(total, count, `${key}: ${total} numbered lines for ${count} code lines`);
  }
});

// ---------------------------------------------------------------------------
// Spotlight: `spotlight start` / `spotlight end` mark output lines to emphasize,
// emitted as 1-based inclusive [from, to] ranges of the snippet's own lines.
// ---------------------------------------------------------------------------
const SPOT_CLASS = [
  `// extract-code svc`,                  // 1
  `class Service {`,                      // 2
  `  // extract-code spotlight start`,    // 3
  `  private store: Store;`,              // 4
  `  // extract-code spotlight end`,      // 5
  `  name = "svc";`,                      // 6
  ``,                                     // 7
  `  // extract-code spotlight start`,    // 8
  `  constructor(store: Store) {`,        // 9
  `    this.store = store;`,              // 10
  `  }`,                                  // 11
  `  // extract-code spotlight end`,      // 12
  ``,                                     // 13
  `  run() {}`,                           // 14
  `}`,                                    // 15
  ``,
].join("\n");

test("spotlight: blocks become ranges of the snippet's own lines", () => {
  const entry = onlyEntry(SPOT_CLASS, ".ts");
  assert.equal(
    entry.code,
    [
      `class Service {`,
      `  private store: Store;`,
      `  name = "svc";`,
      ``,
      `  constructor(store: Store) {`,
      `    this.store = store;`,
      `  }`,
      ``,
      `  run() {}`,
      `}`,
    ].join("\n"),
  );
  assert.deepEqual(entry.spotlight, [[2, 2], [5, 7]]);
  assert.doesNotMatch(entry.code, /spotlight/);
});

test("spotlight: a scoped block applies only to the snippets it names", () => {
  const src = [
    `// extract-code a`,
    `// extract-code b`,
    `class C {`,
    `  // extract-code spotlight start a`,
    `  x = 1;`,
    `  // extract-code spotlight end a`,
    `  y = 2;`,
    `}`,
    ``,
  ].join("\n");
  const entries = extractEntries(src, ".ts");
  assert.deepEqual(entries["a@Fixture.ts"].spotlight, [[2, 2]]);
  assert.equal(entries["b@Fixture.ts"].spotlight, undefined);
});

test("spotlight: a block may name several snippets", () => {
  const src = [
    `// extract-code a`,
    `// extract-code b`,
    `// extract-code c`,
    `class C {`,
    `  // extract-code spotlight start a, c`,
    `  x = 1;`,
    `  // extract-code spotlight end a, c`,
    `}`,
    ``,
  ].join("\n");
  const entries = extractEntries(src, ".ts");
  assert.deepEqual(entries["a@Fixture.ts"].spotlight, [[2, 2]]);
  assert.equal(entries["b@Fixture.ts"].spotlight, undefined);
  assert.deepEqual(entries["c@Fixture.ts"].spotlight, [[2, 2]]);
});

test("spotlight: ranges follow the output when ignored lines precede them", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code ignore start`,
    `  hidden();`,
    `  // extract-code ignore end`,
    `  // extract-code spotlight start`,
    `  shown();`,
    `  // extract-code spotlight end`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, `function f() {\n  shown();\n}`);
  assert.deepEqual(entry.spotlight, [[2, 2]]);
});

test("spotlight: works across additive segments", () => {
  const src = [
    `// extract-code s`,
    `const a = 1;`,
    ``,
    `const skip = 0;`,
    ``,
    `// extract-code s`,
    `function g() {`,
    `  // extract-code spotlight start`,
    `  return a;`,
    `  // extract-code spotlight end`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, `const a = 1;\n\nfunction g() {\n  return a;\n}`);
  assert.deepEqual(entry.spotlight, [[4, 4]]);
});

test("spotlight: XML comment form", () => {
  const src = [
    `<!-- extract-code deps -->`,
    `<dependencies>`,
    `  <!-- extract-code spotlight start -->`,
    `  <dependency>junit</dependency>`,
    `  <!-- extract-code spotlight end -->`,
    `  <dependency>other</dependency>`,
    `</dependencies>`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".xml", "pom.xml");
  assert.deepEqual(entry.spotlight, [[2, 2]]);
});

test("spotlight: an unterminated start runs to the end of the snippet, with a warning", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  a();`,
    `  // extract-code spotlight start`,
    `  b();`,
    `}`,
    ``,
  ].join("\n");
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(msg);
  try {
    assert.deepEqual(onlyEntry(src, ".ts").spotlight, [[3, 4]]);
  } finally {
    console.warn = origWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /unterminated `extract-code spotlight start`/);
});

test("spotlight: an end with no start and a bare `spotlight` are warned and skipped", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight end`,
    `  // extract-code spotlight`,
    `  a();`,
    `}`,
    ``,
  ].join("\n");
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(msg);
  let entries;
  try {
    entries = extractEntries(src, ".ts");
  } finally {
    console.warn = origWarn;
  }
  assert.deepEqual(Object.keys(entries), ["fn@Fixture.ts"], "`spotlight` must not mint a snippet");
  assert.equal(entries["fn@Fixture.ts"].spotlight, undefined);
  assert.equal(warnings.length, 2);
});

// ---------------------------------------------------------------------------
// Named spotlights: `spotlight start:<spot>` / `spotlight end:<spot>` record a
// block under its own name in `spotlights`, apart from the default `spotlight`.
// ---------------------------------------------------------------------------
function withWarnings(fn) {
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(msg);
  try {
    return { result: fn(), warnings };
  } finally {
    console.warn = origWarn;
  }
}

const NAMED_SPOT_CLASS = [
  `// extract-code device`,                       // 1
  `class Device {`,                               // 2
  `  // extract-code spotlight start:get-state`,  // 3
  `  getState() {`,                               // 4
  `    return this.state;`,                       // 5
  `  }`,                                          // 6
  `  // extract-code spotlight end:get-state`,    // 7
  ``,                                             // 8
  `  // extract-code spotlight start:set-power`,  // 9
  `  setPower(on: boolean) {`,                    // 10
  `    this.power = on;`,                         // 11
  `  }`,                                          // 12
  `  // extract-code spotlight end:set-power`,    // 13
  `}`,                                            // 14
  ``,
].join("\n");

test("named spotlight: each name gets its own ranges in `spotlights`", () => {
  const entry = onlyEntry(NAMED_SPOT_CLASS, ".ts");
  assert.equal(
    entry.code,
    [
      `class Device {`,
      `  getState() {`,
      `    return this.state;`,
      `  }`,
      ``,
      `  setPower(on: boolean) {`,
      `    this.power = on;`,
      `  }`,
      `}`,
    ].join("\n"),
  );
  assert.deepEqual(entry.spotlights, { "get-state": [[2, 4]], "set-power": [[6, 8]] });
  assert.deepEqual(Object.keys(entry.spotlights), ["get-state", "set-power"]);
  assert.equal(entry.spotlight, undefined, "named blocks stay out of the default spotlight");
  assert.doesNotMatch(entry.code, /spotlight/);
});

test("named spotlight: a `{/* … */}` marker between JSX elements is read and dropped", () => {
  const src = [
    `// extract-code card`,                              // 1
    `export function Card() {`,                          // 2
    `  return (`,                                        // 3
    `    <div>`,                                         // 4
    `      {/* extract-code spotlight start:title */}`,  // 5
    `      <h2>Title</h2>`,                              // 6
    `      {/* extract-code spotlight end:title */}`,    // 7
    `      <button>Go</button>`,                         // 8
    `    </div>`,                                        // 9
    `  );`,                                              // 10
    `}`,                                                 // 11
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".tsx");
  assert.equal(
    entry.code,
    [
      `export function Card() {`,
      `  return (`,
      `    <div>`,
      `      <h2>Title</h2>`,
      `      <button>Go</button>`,
      `    </div>`,
      `  );`,
      `}`,
    ].join("\n"),
  );
  assert.deepEqual(entry.spotlights, { title: [[4, 4]] });
});

test("named spotlight: `spotlights` is absent without a named block", () => {
  const entry = onlyEntry(SPOT_CLASS, ".ts");
  assert.deepEqual(entry.spotlight, [[2, 2], [5, 7]]);
  assert.equal("spotlights" in entry, false);
});

test("named spotlight: named and unnamed blocks land in separate fields", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start`,
    `  a();`,
    `  // extract-code spotlight end`,
    `  // extract-code spotlight start:second`,
    `  b();`,
    `  // extract-code spotlight end:second`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.deepEqual(entry.spotlight, [[2, 2]]);
  assert.deepEqual(entry.spotlights, { second: [[3, 3]] });
});

test("named spotlight: no list lights every enclosing snippet; a list filters snippets", () => {
  const src = [
    `// extract-code a`,
    `// extract-code b`,
    `// extract-code c`,
    `function f() {`,
    `  // extract-code spotlight start:everywhere`,
    `  one();`,
    `  // extract-code spotlight end:everywhere`,
    `  // extract-code spotlight start:picked a, c`,
    `  two();`,
    `  // extract-code spotlight end:picked a, c`,
    `}`,
    ``,
  ].join("\n");
  const entries = extractEntries(src, ".ts");
  const both = { everywhere: [[2, 2]], picked: [[3, 3]] };
  assert.deepEqual(entries["a@Fixture.ts"].spotlights, both);
  assert.deepEqual(entries["b@Fixture.ts"].spotlights, { everywhere: [[2, 2]] });
  assert.deepEqual(entries["c@Fixture.ts"].spotlights, both);
});

test("named spotlight: `end:<spot>` closes its own name, so blocks may overlap", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start:first`,
    `  a();`,
    `  // extract-code spotlight start:second`,
    `  b();`,
    `  // extract-code spotlight end:first`,
    `  c();`,
    `  // extract-code spotlight end:second`,
    `  d();`,
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => onlyEntry(src, ".ts"));
  assert.deepEqual(result.spotlights, { first: [[2, 3]], second: [[3, 4]] });
  assert.deepEqual(warnings, []);
});

test("named spotlight: blocks may nest", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start:outer`,
    `  a();`,
    `  // extract-code spotlight start:inner`,
    `  b();`,
    `  // extract-code spotlight end:inner`,
    `  c();`,
    `  // extract-code spotlight end:outer`,
    `  d();`,
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => onlyEntry(src, ".ts"));
  assert.deepEqual(result.spotlights, { outer: [[2, 4]], inner: [[3, 3]] });
  assert.deepEqual(warnings, []);
});

test("named spotlight: a bare `spotlight end` closes an unnamed block, never a named one", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start`,
    `  a();`,
    `  // extract-code spotlight start:named`,
    `  b();`,
    `  // extract-code spotlight end`,
    `  c();`,
    `  // extract-code spotlight end:named`,
    `  d();`,
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => onlyEntry(src, ".ts"));
  assert.deepEqual(result.spotlight, [[2, 3]]);
  assert.deepEqual(result.spotlights, { named: [[3, 4]] });
  assert.deepEqual(warnings, []);
});

test("named spotlight: a bare `spotlight end` with only a named block open is warned and skipped", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start:named`,
    `  a();`,
    `  // extract-code spotlight end`,
    `  b();`,
    `  // extract-code spotlight end:named`,
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => onlyEntry(src, ".ts"));
  assert.deepEqual(result.spotlights, { named: [[2, 3]] });
  assert.equal(result.spotlight, undefined);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /`extract-code spotlight end` with no open `spotlight start`/);
});

test("named spotlight: a reused name is one spotlight with several ranges", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start:calls`,
    `  a();`,
    `  // extract-code spotlight end:calls`,
    `  b();`,
    `  // extract-code spotlight start:calls`,
    `  c();`,
    `  // extract-code spotlight end:calls`,
    `}`,
    ``,
  ].join("\n");
  assert.deepEqual(onlyEntry(src, ".ts").spotlights, { calls: [[2, 2], [4, 4]] });
});

test("named spotlight: a reused name spans additive segments", () => {
  const src = [
    `// extract-code parts`,
    `// extract-code spotlight start:both`,
    `const a = 1;`,
    `// extract-code spotlight end:both`,
    `// extract-code end parts`,
    `const skipped = 0;`,
    `// extract-code parts`,
    `function f() {`,
    `  // extract-code spotlight start:both`,
    `  g();`,
    `  // extract-code spotlight end:both`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, [`const a = 1;`, ``, `function f() {`, `  g();`, `}`].join("\n"));
  assert.deepEqual(entry.spotlights, { both: [[1, 1], [4, 4]] });
});

test("named spotlight: ranges follow the output when ignored lines precede them", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code ignore start`,
    `  hidden();`,
    `  // extract-code ignore end`,
    `  // extract-code spotlight start:shown`,
    `  shown();`,
    `  // extract-code spotlight end:shown`,
    `  tail();`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, [`function f() {`, `  shown();`, `  tail();`, `}`].join("\n"));
  assert.deepEqual(entry.spotlights, { shown: [[2, 2]] });
});

test("named spotlight: ranges are lines of the re-indented code", () => {
  const src = [
    `class Outer {`,
    `  // extract-code method`,
    `  run() {`,
    `    // extract-code spotlight start:body`,
    `    work();`,
    `    // extract-code spotlight end:body`,
    `  }`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, [`run() {`, `  work();`, `}`].join("\n"));
  assert.deepEqual(entry.spotlights, { body: [[2, 2]] });
});

test("named spotlight: a block outside a snippet adds nothing to it", () => {
  const src = [
    `// extract-code spotlight start:elsewhere`,
    `const before = 0;`,
    `// extract-code spotlight end:elsewhere`,
    `// extract-code fn`,
    `function f() {}`,
    ``,
  ].join("\n");
  assert.equal("spotlights" in onlyEntry(src, ".ts"), false);
});

test("named spotlight: an unterminated start runs to the end of the snippet, with a warning", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  a();`,
    `  // extract-code spotlight start:rest`,
    `  b();`,
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => onlyEntry(src, ".ts"));
  assert.deepEqual(result.spotlights, { rest: [[3, 4]] });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /unterminated `extract-code spotlight start:rest`/);
});

test("named spotlight: an end with no open start of that name is warned and skipped", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start:one`,
    `  a();`,
    `  // extract-code spotlight end:two`,
    `  b();`,
    `  // extract-code spotlight end:one`,
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => extractEntries(src, ".ts"));
  assert.deepEqual(Object.keys(result), ["fn@Fixture.ts"]);
  assert.deepEqual(result["fn@Fixture.ts"].spotlights, { one: [[2, 3]] });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /`extract-code spotlight end:two` with no open `spotlight start:two`/);
});

test("named spotlight: an empty name is warned and skipped", () => {
  const src = [
    `// extract-code fn`,
    `function f() {`,
    `  // extract-code spotlight start:`,
    `  a();`,
    `  // extract-code spotlight end:`,
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => extractEntries(src, ".ts"));
  assert.deepEqual(Object.keys(result), ["fn@Fixture.ts"]);
  assert.equal(result["fn@Fixture.ts"].spotlight, undefined);
  assert.equal("spotlights" in result["fn@Fixture.ts"], false);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /`extract-code spotlight start:` needs a name after the colon/);
  assert.match(warnings[1], /`extract-code spotlight end:` needs a name after the colon/);
});

test("named spotlight: directive words are accepted as spotlight names", () => {
  const names = ["start", "end", "ignore", "spotlight"];
  const src = [
    `// extract-code fn`,
    `function f() {`,
    ...names.flatMap((n, i) => [
      `  // extract-code spotlight start:${n}`,
      `  call${i}();`,
      `  // extract-code spotlight end:${n}`,
    ]),
    `}`,
    ``,
  ].join("\n");
  const { result, warnings } = withWarnings(() => extractEntries(src, ".ts"));
  assert.deepEqual(Object.keys(result), ["fn@Fixture.ts"]);
  assert.deepEqual(result["fn@Fixture.ts"].spotlights, {
    start: [[2, 2]],
    end: [[3, 3]],
    ignore: [[4, 4]],
    spotlight: [[5, 5]],
  });
  assert.deepEqual(warnings, []);
});

test("named spotlight: Java line and block comment forms", () => {
  const src = [
    `// extract-code svc`,
    `public class Service {`,
    `    // extract-code spotlight start:field`,
    `    private int count;`,
    `    // extract-code spotlight end:field`,
    `    /* extract-code spotlight start:method svc */`,
    `    public void run() {}`,
    `    /* extract-code spotlight end:method svc */`,
    `}`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".java");
  assert.deepEqual(entry.spotlights, { field: [[2, 2]], method: [[3, 3]] });
  assert.doesNotMatch(entry.code, /spotlight/);
});

test("named spotlight: C and C++ comment forms", () => {
  const src = [
    `// extract-code loop`,
    `void loop() {`,
    `  // extract-code spotlight start:read`,
    `  int v = read();`,
    `  // extract-code spotlight end:read`,
    `  /* extract-code spotlight start:write */`,
    `  write(v);`,
    `  /* extract-code spotlight end:write */`,
    `}`,
    ``,
  ].join("\n");
  for (const ext of [".c", ".cpp", ".ino"]) {
    assert.deepEqual(onlyEntry(src, ext).spotlights, { read: [[2, 2]], write: [[3, 3]] }, ext);
  }
});

test("named spotlight: XML comment form", () => {
  const src = [
    `<!-- extract-code deps -->`,
    `<dependencies>`,
    `  <!-- extract-code spotlight start:core -->`,
    `  <dependency>core</dependency>`,
    `  <!-- extract-code spotlight end:core -->`,
    `  <!-- extract-code spotlight start:extra deps -->`,
    `  <dependency>extra</dependency>`,
    `  <!-- extract-code spotlight end:extra deps -->`,
    `</dependencies>`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".xml");
  assert.deepEqual(entry.spotlights, { core: [[2, 2]], extra: [[3, 3]] });
  assert.doesNotMatch(entry.code, /spotlight/);
});

test("named spotlight: whole-file snippets carry them", () => {
  const src = [
    `// extract-code file`,
    `import { a } from "./a";`,
    ``,
    `// extract-code spotlight start:call`,
    `a();`,
    `// extract-code spotlight end:call`,
    ``,
  ].join("\n");
  const entry = onlyEntry(src, ".ts");
  assert.equal(entry.code, `import { a } from "./a";\n\na();\n`);
  assert.deepEqual(entry.spotlights, { call: [[3, 3]] });
});
