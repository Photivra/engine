// SPDX-License-Identifier: Apache-2.0
// Unit tests of the documentation, licence and identity gates' logic (node --test scripts/test-gates.mjs).
// Named test-*.mjs, not *.test.*, so Vitest does not collect it (it needs no recorded shard time).
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import test from "node:test";
import { anchors, headings, headingSlug } from "./lib/anchors.mjs";
import { codeBlocks } from "./lib/doc-code-blocks.mjs";
import { checkLinks, repositoryWebUrl } from "./check-release-docs.mjs";
import { licenseAllowed, checkLockfile } from "./check-license-policy.mjs";
import { identityViolations, isText } from "./check-project-identity.mjs";
import { orphanPages } from "./lib/generated-pages.mjs";
import { licenseHeaderViolations } from "./check-license-headers.mjs";
import { declaredDependencyFields } from "./lib/dependency-fields.mjs";
import { copyrightRange, copyrightYearViolations, releaseYear, withCopyrightYears } from "./lib/copyright-years.mjs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = "https://github.com/Photivra/engine";

function tree(files) {
  return { read: (path) => files[path], exists: (path) => path in files || Object.keys(files).some((file) => file.startsWith(`${path}/`)) };
}

test("heading ids follow GitHub's rule and skip fenced code (#709, gaps 3 and 4)", () => {
  assert.equal(headingSlug("Depth of field and defocus"), "depth-of-field-and-defocus");
  assert.equal(headingSlug("`calculateDepthOfField`"), "calculatedepthoffield");
  assert.equal(headingSlug("Limits and refusals (2.27.0)"), "limits-and-refusals-2270");
  assert.equal(headingSlug("optics/depth-of-field.ts"), "opticsdepth-of-fieldts");
  const text = "# Title\n\n## Usage\n\n```sh\n# not a heading\n## nor this\n```\n\n## Usage\n\n~~~\n## inside a tilde fence\n~~~\n### Usage\n";
  assert.deepEqual(headings(text).map((h) => [h.level, h.id]), [[1, "title"], [2, "usage"], [2, "usage-1"], [3, "usage-2"]]);
  assert.ok(!anchors(text).has("not-a-heading"));
  // A longer fence is closed only by a fence at least as long.
  assert.deepEqual([...anchors("````md\n```\n# x\n````\n# y\n")], ["y"]);
});

test("the docs' code blocks: an indented fence closes at its own indentation, not at a later fence (2.31.0, #835, #912)", () => {
  const text = "- A list item:\n\n  ```ts\n  import { a } from \"@photivra/engine\";\n  a();\n  ```\n- Prose `b`.\n\n```formula\nx = 1\n```\n\n```js\nc();\n```\n";
  assert.deepEqual(codeBlocks(text).map(({ index, code }) => ({ index, code })), [
    { index: 0, code: 'import { a } from "@photivra/engine";\na();' },
    { index: 1, code: "c();" },
  ]);
});

test("docs:check resolves absolute links to the repository (#694)", () => {
  assert.equal(repositoryWebUrl("git+https://github.com/Photivra/engine.git"), REPO);
  const files = { "README.md": "", "docs/USAGE.md": "# Usage\n\n## Depth of field\n", "docs/api/x.md": "" };
  const good = { ...files, "README.md": `[a](${REPO}/blob/main/docs/USAGE.md#depth-of-field) [b](${REPO}/tree/main/docs/api) [c](docs/USAGE.md)` };
  const { read, exists } = tree(good);
  assert.deepEqual(checkLinks(["README.md"], read, exists, REPO), { links: 3, repositoryLinks: 2 });
  const missing = tree({ ...files, "README.md": `[x](${REPO}/blob/main/docs/NOPE.md)` });
  assert.throws(() => checkLinks(["README.md"], missing.read, missing.exists, REPO), /Missing navigation/);
  const heading = tree({ ...files, "README.md": `[x](${REPO}/blob/main/docs/USAGE.md#no-such-heading)` });
  assert.throws(() => checkLinks(["README.md"], heading.read, heading.exists, REPO), /Missing heading/);
  // Relative links and fragment-only links behave as before.
  const relative = tree({ ...files, "docs/A.md": "## Here\n[x](#here) [y](USAGE.md#usage) [z](../README.md)" });
  assert.deepEqual(checkLinks(["docs/A.md"], relative.read, relative.exists, REPO), { links: 3, repositoryLinks: 0 });
  const broken = tree({ ...files, "docs/A.md": "[x](MISSING.md)" });
  assert.throws(() => checkLinks(["docs/A.md"], broken.read, broken.exists, REPO), /Missing navigation/);
});

test("docs:check fails when it resolved no absolute link although the documents hold some (#694)", () => {
  // A link form the link pattern does not read (here, with a title) leaves the repository's address unresolved.
  const { read, exists } = tree({ "README.md": `[x](${REPO}/blob/main/README.md "title")` });
  assert.throws(() => checkLinks(["README.md"], read, exists, REPO), /no longer matches/);
});

test("the licence gate refuses compound expressions with AND (ci-11 in #703)", () => {
  // Licence identifiers are assembled from parts so the repository's licence scan reads none in this file.
  const id = (...parts) => parts.join("-");
  const [mit, apache, gpl3, lgpl3, mpl, zeroBsd, cc0] = [id("MIT"), id("Apache", "2.0"), id("GPL", "3.0", "only"), id("LGPL", "3.0", "only"), id("MPL", "2.0"), id("0BSD"), id("CC0", "1.0")];
  assert.equal(licenseAllowed(`(${mit} OR Unlicense) AND (${gpl3} OR ${lgpl3})`, false), false);
  assert.equal(licenseAllowed(`${mit} AND ${gpl3}`, false), false);
  assert.equal(licenseAllowed(gpl3, false), false);
  assert.equal(licenseAllowed(`${mit} OR ${apache}`, false), true);
  assert.equal(licenseAllowed(`(${mit} OR ${cc0})`, false), true);
  assert.equal(licenseAllowed(`${apache} WITH LLVM-exception`, false), false);
  assert.equal(licenseAllowed(mpl, false), false);
  assert.equal(licenseAllowed(mpl, true), true);
  assert.equal(licenseAllowed(zeroBsd, true), true);
  assert.equal(licenseAllowed(zeroBsd, false), false);
  const lock = { packages: { "": {}, "node_modules/a": { license: mit }, "node_modules/b": {}, "node_modules/s": { link: true, resolved: "stub" }, stub: { license: apache, dev: true } } };
  assert.deepEqual(checkLockfile(lock, "x").violations, ["x: node_modules/b: missing license metadata"]);
});

test("the identity gate reads every text file and any host domain (#696)", () => {
  const host = (domain) => `https://app-${"stag"}ing.${domain}/`;
  for (const domain of ["example.com", "example.xyz", "pages.dev", "example.co.uk"]) {
    assert.equal(identityViolations("NODE_SUPPORT.md", `see ${host(domain)}`).length, 1, domain);
  }
  assert.equal(identityViolations("x.md", `${"stag"}ing.example.com`).length, 1);
  assert.deepEqual(identityViolations("x.md", `${"stag"}ing buffers`), []);
  assert.deepEqual(identityViolations("x.ts", `${"stag"}ingBuffer.size; i < ${"stag"}ing.length; ${"stag"}ing.getMappedRange().slice(0)`), []);
  for (const dir of ["/Users/x/", "/home/x/", "/private/tmp/x/", "/tmp/x/"]) {
    assert.equal(identityViolations("docs/validation/r/results.jsonl", `{"differenceImage":"${dir}00-app.png"}`).length, 1, dir);
  }
  assert.deepEqual(identityViolations("docs/validation/r/results.jsonl", '{"differenceImage":"00-app.png"}'), []);
  assert.deepEqual(identityViolations("docs/DEVELOPERS.md", "python3.13 -m venv /tmp/scancode-venv"), []);
  assert.equal(isText("site/index.html", Buffer.from("<p>")), true);
  assert.equal(isText("scripts/verify.py", Buffer.from("print()")), true);
  assert.equal(isText("a.png", Buffer.from("text")), false);
  assert.equal(isText("a.bin", Buffer.from([1, 0, 2])), false);
});

test("the API-reference check names a page it no longer generates (ci-09 in #703)", () => {
  const listing = ["camera-field-of-view.md", "exports.json", "optics-depth-of-field.md", "zz-removed-module.md", "notes.txt"];
  const emitted = new Set(["docs/api/camera-field-of-view.md", "docs/api/optics-depth-of-field.md", "docs/api/exports.json"]);
  assert.deepEqual(orphanPages("docs/api", listing, emitted), ["docs/api/zz-removed-module.md"]);
  assert.deepEqual(orphanPages("docs/api", listing.filter((name) => name !== "zz-removed-module.md"), emitted), []);
  // Only generated kinds count: a page or JSON file the generator could have written, not any file.
  assert.deepEqual(orphanPages("docs/api", ["old.json"], new Set()), ["docs/api/old.json"]);
});

test("the SPDX-header gate reads test/, .github/ and the root configuration files (ci-15 in #703)", async () => {
  const root = mkdtempSync(join(tmpdir(), "spdx-gate-"));
  try {
    const write = (path, text) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); };
    const header = "// SPDX-License-Identifier: Apache-2.0\n";
    for (const path of ["src/a.ts", "scripts/b.mjs", "site/c.mjs", "test/d.test.ts", ".github/e.mjs", "vitest.config.ts", "eslint.config.js", "scripts/lib/f.d.mts"])
      write(path, header + "export {};\n");
    write("site/node_modules/pkg/index.js", "module.exports = 1;\n");
    write("README.md", "# no header needed\n");
    assert.deepEqual(await licenseHeaderViolations(root), []);
    for (const path of ["test/new.test.ts", ".github/new-tool.mjs", "vitest.webgpu.config.ts", "eslint.config.js", "test/helpers/g.js"]) write(path, "export {};\n");
    assert.deepEqual(await licenseHeaderViolations(root), [".github/new-tool.mjs", "eslint.config.js", "test/helpers/g.js", "test/new.test.ts", "vitest.webgpu.config.ts"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the no-runtime-dependency checks read every dependency field (ci-22 in #703)", () => {
  assert.deepEqual(declaredDependencyFields({ name: "@photivra/engine", devDependencies: { vitest: "4" } }), []);
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies", "bundleDependencies", "bundledDependencies"])
    assert.deepEqual(declaredDependencyFields({ devDependencies: {}, [field]: field.startsWith("bundle") ? ["left-pad"] : { "left-pad": "1.3.0" } }), [field]);
  // #659: the published manifest declares none of the fields at all, so an empty one is refused too.
  assert.deepEqual(declaredDependencyFields({ optionalDependencies: {} }), ["optionalDependencies"]);
});

test("NOTICE and LICENSE carry the copyright range to the release year (#815)", () => {
  assert.equal(copyrightRange(2026), "2026");
  assert.equal(copyrightRange(2027), "2026\u20132027");
  assert.throws(() => copyrightRange(2025), /before the first copyright year/u);
  const changelog = "# Changelog\n\n## 2.31.0 \u2014 unreleased (prepared January 4, 2027)\n\n## 2.30.0 \u2014 published December 20, 2026\n";
  assert.equal(releaseYear(changelog, "2.31.0"), 2027);
  assert.equal(releaseYear(changelog, "2.30.0"), 2026);
  assert.equal(releaseYear(changelog, "2.29.0"), null);
  assert.equal(releaseYear("## 2.30.0 \u2014 unreleased\n", "2.30.0"), null);
  const files = {
    notice: "Photivra\nCopyright 2026 Shackelford Creative, LLC\n\nThis repository\u2026\n\nCopyright (c) 2023 Someone Else\n",
    license: "   END OF TERMS AND CONDITIONS\n\n   Copyright [yyyy] [name of copyright owner]\n\n   Licensed under\n"
  };
  assert.equal(copyrightYearViolations(files, 2026).length, 1, "the template LICENSE line is reported");
  const in2027 = withCopyrightYears(files, 2027);
  assert.equal(in2027.notice.split("\n")[1], "Copyright 2026\u20132027 Shackelford Creative, LLC");
  assert.ok(in2027.notice.includes("Copyright (c) 2023 Someone Else"), "only line 2 changes");
  assert.ok(in2027.license.includes("\n   Copyright 2026\u20132027 Shackelford Creative, LLC\n"));
  assert.deepEqual(copyrightYearViolations(in2027, 2027), []);
  assert.equal(copyrightYearViolations(in2027, 2028).length, 2, "a release in a later year fails until release:prepare runs");
  assert.deepEqual(copyrightYearViolations(withCopyrightYears(in2027, 2028), 2028), []);
  assert.throws(() => withCopyrightYears({ ...files, notice: "Photivra\n" }, 2027), /NOTICE: line 2/u);
  // The repository's own files: NOTICE's last year is the year of package.json's version in CHANGELOG.md.
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const year = releaseYear(readFileSync("CHANGELOG.md", "utf8"), pkg.version);
  assert.ok(year !== null, `CHANGELOG.md has a dated ${pkg.version} heading`);
  assert.deepEqual(copyrightYearViolations({ notice: readFileSync("NOTICE", "utf8"), license: readFileSync("LICENSE", "utf8") }, year), []);
});
