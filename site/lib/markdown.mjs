// SPDX-License-Identifier: Apache-2.0
// Markdown to HTML with marked: GitHub heading ids from the shared anchors module, link rewriting, named and focusable
// scroll regions for tables and code, code colored at build time (highlight.mjs), formula blocks from `formula` fences,
// task lists without form controls, and raw HTML shown as text.
import { Marked } from "marked";
import { headings as sharedHeadings, headingSlug } from "../../scripts/lib/anchors.mjs";
import { escapeHtml, decodeEntities } from "./html.mjs";
import { highlight } from "./highlight.mjs";

let context = null;

const renderer = {
  heading(token) {
    const depth = Math.min(6, Math.max(1, token.depth + context.shift));
    let inner = this.parser.parseInline(token.tokens);
    const kind = token.depth === 2 ? context.exportKinds?.get(token.text) : undefined;
    if (kind) inner = `<code>${escapeHtml(token.text)}</code> <span class="kind">${kind}</span>`;
    context.lastHeading = plainInline(token.tokens);
    return `<h${depth} id="${escapeHtml(token._id)}">${inner}</h${depth}>\n`;
  },
  code(token) {
    const lang = (token.lang ?? "").split(/\s/u)[0];
    if (lang === "formula") return formula(token.text);
    const kind = context.codeLabel(lang);
    const count = (context.regions.get(kind) ?? 0) + 1;
    context.regions.set(kind, count);
    const text = token.text.replace(/\n$/u, "");
    const figure = token._codeIndex !== undefined ? context.figures?.(token._codeIndex) ?? "" : "";
    return `<pre class="code" tabindex="0" role="region" aria-label="${escapeHtml(`${kind} ${count}`)}"><code>${highlight(text, lang)}</code></pre>\n${figure}`;
  },
  table(token) {
    context.tables++;
    const caption = `Table ${context.tables}${context.lastHeading ? ` under “${context.lastHeading}”` : ""}`;
    const plan = tablePlan(token);
    const cellClass = (index, body) => {
      const names = [...plan.columns[index], ...(body && plan.text.has(index) ? ["text"] : [])];
      return names.length ? ` class="${names.join(" ")}"` : "";
    };
    const head = token.header.map((cell, index) => `<th scope="col"${cellClass(index, false)}>${tableCell(this.parser.parseInline(cell.tokens), { header: true })}</th>`).join("");
    const body = token.rows.map((row) => `<tr>${row.map((cell, index) => {
      const html = tableCell(this.parser.parseInline(cell.tokens), { first: index === 0 });
      return index === 0 && plan.rowHeaders ? `<th scope="row"${cellClass(index, true)}>${html}</th>` : `<td${cellClass(index, true)}>${html}</td>`;
    }).join("")}</tr>`).join("\n");
    const tableClass = plan.table.length ? ` class="${plan.table.join(" ")}"` : "";
    return `<div class="scroll" tabindex="0" role="region" aria-label="${escapeHtml(caption)}"><table${tableClass}><caption class="sr-only">${escapeHtml(caption)}</caption>\n<thead><tr>${head}</tr></thead>\n<tbody>${body}</tbody></table></div>\n`;
  },
  link(token) {
    const href = context.link(token.href);
    return `<a href="${escapeHtml(href)}">${this.parser.parseInline(token.tokens)}</a>`;
  },
  html(token) {
    return escapeHtml(token.text);
  },
  image(token) {
    throw new Error(`${context.from}: images in Markdown are not supported by the site (${token.href})`);
  },
  checkbox({ checked }) {
    return `<span class="task${checked ? " done" : ""}" role="img" aria-label="${checked ? "Done" : "Not done"}"></span> `;
  }
};

/**
 * A fenced `formula` block as a formula block (#806; not `math`, which GitHub renders as LaTeX): plain text, one equation per line, aligned at its first "=" (a line
 * that starts with "=", "≈", "∝", "≤" or "≥" continues the one above, its sign in the operator cell; a line without "=" stays whole in the right column). After a blank line,
 * "name: meaning" lines are the "where" list, and those names are set as variables (`<var>`) in the equations wherever
 * no letter or "_" touches them and no digit follows (so "2f" and "f²" mark f). The cells are table cells, so selecting and copying gives the plain text, a tab on each side of "=".
 * @param {string} text
 */
export function formula(text) {
  const [equations, where = ""] = text.replace(/\n+$/u, "").split(/\n[ \t]*\n/u);
  const terms = where.split("\n").filter((line) => line.trim()).map((line) => {
    const match = line.match(/^\s*(.+?):\s+(.+)$/u);
    if (!match) throw new Error(`${context.from}: a formula's "where" line is not "name: meaning": ${JSON.stringify(line)}`);
    return { name: match[1], meaning: match[2] };
  });
  const names = terms.map((term) => term.name).sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const standalone = names.length ? new RegExp(`(?<![\\p{L}_])(${names.join("|")})(?![\\p{L}0-9_])`, "gu") : null;
  const math = (part) => (standalone ? part.split(standalone).map((piece, index) => (index % 2 ? `<var>${escapeHtml(piece)}</var>` : escapeHtml(piece))).join("") : escapeHtml(part));
  const rows = equations.split("\n").filter((line) => line.trim()).map((line) => {
    // A line that starts with ≈, ∝, ≤ or ≥ continues the one above, like a line that starts with "=": the sign is the
    // operator cell, so it aligns with the "=" signs.
    const lead = line.trim().match(/^([≈∝≤≥])\s*(.*)$/u);
    const match = lead ? null : line.match(/^(.*?)(?<![<>=!])=(?!=)(.*)$/u);
    const [left, op, right] = lead ? ["", lead[1], lead[2].trim()] : match ? [match[1].trim(), "=", match[2].trim()] : ["", "", line.trim()];
    return `<span class="eq"><span>${math(left)}</span><span>${op}</span><span>${math(right)}</span></span>`;
  }).join("");
  const count = (context.regions.get("Formula") ?? 0) + 1;
  context.regions.set("Formula", count);
  const list = terms.length ? `<dl>${terms.map((term) => `<dt>${math(term.name)}</dt><dd>${escapeHtml(term.meaning)}</dd>`).join("")}</dl>` : "";
  return `<div class="formula" tabindex="0" role="group" aria-label="Formula ${count}"><span class="eqs">${rows}</span>${list}</div>\n`;
}

// The table pattern (docs/design/engine-site.md, section 8.4; #850, #852, #851): the renderer marks what must stay
// together and the stylesheet stops breaking inside it. Rule numbers are those of the design's table.
const VALUE_MAX = 24;
const HEADER_VALUE_MAX = 12;
const PAIR_SIDE_MAX = 32;
const PARENTHESIS_MAX = 20;
const LONG_NAME = 20;
const PIN_NAME_MAX = 12;
const TEXT_COLUMN = 60;
// A number: an optional sign, digits grouped by "," or by a space (1 024, 210 000), and an optional decimal part.
const NUMBER = String.raw`[−+-]?(?:\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?!\d)|\d+(?:,\d{3})*)(?:\.\d+)?`;
// A unit after a number: one of these, or a compound of them with "/" (cycles/pixel, rad/s).
const UNIT_BASE = String.raw`%|‰|°[CF]?|°|L\*|K|s|ms|µs|ns|min|h|m|mm|mm²|cm|µm|µm²|nm|km|px|pt|B|kB|KB|MB|GB|KiB|MiB|bytes?|bits?|MP|e⁻|EV|dB|lx|cd|nits?|Hz|kHz|MHz|lm|W|mW|ppm|sites?|pixels?|cycles?|rad|mrad|lp|stops?|deg`;
const UNIT = String.raw`(?:${UNIT_BASE})(?:/(?:${UNIT_BASE}))*`;
/** A number with its unit, or a space-grouped number, as the browser check reads them (a match holds a space). */
export const NUMBER_WITH_UNIT = String.raw`(?<![\p{L}\p{N}.])${NUMBER}(?:[ \u00A0](?:${UNIT}))?(?![\p{L}\p{N}])`;
const TEXT_VALUE = new RegExp([
  // 2 to 4 numbers separated by ", " (not part of a longer list)
  String.raw`(?<![\p{L}\p{N}.]|\d, )${NUMBER}(?:, ${NUMBER}){1,3}(?!, [−+-]?\d|[\p{L}\p{N}])`,
  // a number with its unit, or numbers joined by " × " (96 × 64)
  String.raw`(?<![\p{L}\p{N}.])${NUMBER}(?: × ${NUMBER})+(?: (?:${UNIT}))?(?![\p{L}\p{N}])`,
  String.raw`(?<![\p{L}\p{N}.])${NUMBER}[ \u00A0](?:${UNIT})(?![\p{L}\p{N}])`,
  // a number grouped by spaces (1 024)
  String.raw`(?<![\p{L}\p{N}.])[−+-]?\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?!\d)(?:\.\d+)?(?![\p{L}\p{N}])`,
  // a run joined by hyphens (PV-N1, gamut-edge)
  String.raw`(?<![\p{L}\p{N}-])[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+(?![\p{L}\p{N}-])`
].join("|"), "gu");
const HEX = /^#[0-9A-Fa-f]{6}$/u;
const NUMERIC_CELL = new RegExp(String.raw`^(?:${NUMBER}|[—–-])$`, "u");
const ARROW = " → ";

const wrap = (html) => `<span class="v">${html}</span>`;

/** Rule 7: the swatch of an sRGB hex value, its fill the value's own text. */
export function swatch(hex) {
  return `<svg class="sw" viewBox="0 0 1 1" aria-hidden="true" focusable="false"><rect width="1" height="1" fill="${escapeHtml(hex)}"/></svg>`;
}

/** Rules 1, 2, 4 and 7 for one code span. `text` is the decoded code. */
function codeSpan(text, first) {
  if (HEX.test(text)) return wrap(`${swatch(text)}<code>${escapeHtml(text)}</code>`);
  // Rule 2: a code span of at most 24 characters, spaces included, is a value without any <wbr>.
  if (first || text.length <= VALUE_MAX) return `<code class="v">${escapeHtml(text)}</code>`;
  // Rule 4, over 24 characters: break after . ( , and _ (not after a "." between two digits), and inside a name of more than 20 letters before an inner
  // capital (decision 5). Nothing is written at spaces or hyphens: the browser breaks after them.
  const broken = text.replace(/[\p{L}\p{N}]+/gu, (name) => (name.length > LONG_NAME ? name.replace(/(?<=\p{Ll}|\p{N})(?=\p{Lu})/gu, "\u0000") : name))
    // After ( , _ and after a "." unless the "." is between two digits (a decimal number, 0.18).
    .replace(/(?<=[(,_])(?=.)|(?<=(?<!\d)\.)(?=.)|(?<=\.)(?=\D)/gu, "\u0000");
  return `<code>${escapeHtml(broken).replaceAll("\u0000", "<wbr>")}</code>`;
}

/** Rule 2 inside plain text: number groups, numbers with units, hyphenated runs. Returns HTML. */
function textValues(text) {
  let out = "";
  let at = 0;
  for (const match of text.matchAll(TEXT_VALUE)) {
    if (match[0].length > VALUE_MAX) continue;
    out += escapeHtml(text.slice(at, match.index)) + wrap(escapeHtml(match[0]));
    at = match.index + match[0].length;
  }
  return out + escapeHtml(text.slice(at));
}

/** Splits inline HTML into code spans (as atoms), other tags, and decoded text. */
function inlineParts(html) {
  const parts = [];
  for (const match of html.matchAll(/<code>([\s\S]*?)<\/code>|<[^>]+>|[^<]+/gu)) {
    if (match[1] !== undefined) parts.push({ kind: "code", text: decodeEntities(match[1]) });
    else if (match[0].startsWith("<")) parts.push({ kind: "tag", html: match[0] });
    else parts.push({ kind: "text", text: decodeEntities(match[0]) });
  }
  return parts;
}

/** A run of text and code without other tags: parentheses (rule 2), before → after pairs (rule 3), then the rest. */
function segment(units, first) {
  // Units: { kind: "text", text } | { kind: "code", text } | { kind: "value", html, text } | { kind: "arrow" }.
  let list = [];
  for (const unit of units) {
    if (unit.kind !== "text") {
      list.push(unit.kind === "code" ? { kind: "atom", html: codeSpan(unit.text, first), text: unit.text } : unit);
      continue;
    }
    let at = 0;
    for (const match of unit.text.matchAll(/\([^()]*\)/gu)) {
      if (match[0].length > PARENTHESIS_MAX) continue;
      if (match.index > at) list.push({ kind: "text", text: unit.text.slice(at, match.index) });
      list.push({ kind: "value", html: wrap(escapeHtml(match[0])), text: match[0] });
      at = match.index + match[0].length;
    }
    if (at < unit.text.length) list.push({ kind: "text", text: unit.text.slice(at) });
  }
  // Arrows outside the parentheses split the run into parts.
  const parts = [[]];
  for (const unit of list) {
    if (unit.kind !== "text" || !unit.text.includes(ARROW)) {
      parts.at(-1).push(unit);
      continue;
    }
    unit.text.split(ARROW).forEach((piece, index) => {
      if (index) parts.push([]);
      if (piece) parts.at(-1).push({ kind: "text", text: piece });
    });
  }
  const render = (units) => units.map((unit) => (unit.kind === "text" ? textValues(unit.text) : unit.html)).join("");
  if (parts.length === 1) return render(parts[0]);
  // A side reaches from its arrow to the nearest parenthesis value or the run's end, white space outside. A side of at
  // most 32 characters is one value; the arrow starts the second side, so a pair breaks only before its arrow.
  const raw = (units) => units.map((unit) => (unit.kind === "text" ? escapeHtml(unit.text) : unit.html)).join("");
  const length = (units) => units.map((unit) => unit.text).join("").trim().length;
  let out = "";
  parts.forEach((part, index) => {
    const value = part.findIndex((unit) => unit.kind === "value");
    const cut = index === 0 ? part.findLastIndex((unit) => unit.kind === "value") + 1 : value < 0 ? part.length : value;
    const [before, after] = [part.slice(0, cut), part.slice(cut)];
    const mine = index === 0 ? after : before;
    const fits = length(mine) > 0 && length(mine) <= PAIR_SIDE_MAX;
    const html = raw(mine);
    const lead = html.match(/^\s*/u)[0];
    const trail = html.match(/\s*$/u)[0];
    // A side that is one value already (a hex value with its swatch, a short code span, a parenthesis) is not wrapped
    // twice: its own .v is dropped for the side's.
    const solid = mine.filter((unit) => unit.kind !== "text" || unit.text.trim());
    const core = solid.length === 1 ? html.trim().replace(/^<span class="v">([\s\S]*)<\/span>$/u, "$1").replace(/^<code class="v">/u, "<code>") : html.trim();
    if (index === 0) out += render(before) + (fits ? lead + wrap(core) + trail : render(mine));
    else out += (fits ? ` ${wrap(`→ ${core}`)}${trail}` : ARROW + render(mine)) + render(after);
  });
  return out;
}

/**
 * One table cell's inline HTML in the table pattern (rules 1 to 4 and 7). `first`: a body cell of the first column
 * (rule 1); `header`: a header cell, whose whole text is one value when it is at most 12 characters.
 * @param {string} html The cell as marked renders it.
 * @param {{ first?: boolean, header?: boolean }} [where]
 */
export function tableCell(html, { first = false, header = false } = {}) {
  const parts = inlineParts(html);
  if (header && parts.every((part) => part.kind === "text")) {
    const text = parts.map((part) => part.text).join("");
    if (!text.includes(ARROW) && /\s/u.test(text.trim()) && text.trim().length <= HEADER_VALUE_MAX) return wrap(escapeHtml(text));
  }
  let out = "";
  let run = [];
  for (const part of parts) {
    if (part.kind === "tag") {
      out += segment(run, first) + part.html;
      run = [];
    } else run.push(part);
  }
  return out + segment(run, first);
}

/** Table-level rules 5, 6 and 8 from the cells' plain text. */
export function tablePlan(token) {
  const count = token.header.length;
  const body = token.rows.map((row) => row.map((cell) => ({ text: plainInline(cell.tokens).trim(), name: cell.tokens.length === 1 && cell.tokens[0].type === "codespan" })));
  const firsts = body.map((row) => row[0]);
  const rowHeaders = firsts.length > 0 && firsts.every((cell) => cell.text && (cell.name || cell.text.length <= VALUE_MAX)) && new Set(firsts.map((cell) => cell.text)).size === firsts.length;
  const columns = token.header.map((_, index) => {
    if (token.align[index] === "right") return ["num"];
    if (token.align[index] === "center") return ["center"];
    return body.length && body.every((row) => NUMERIC_CELL.test(row[index]?.text ?? "")) ? ["num"] : [];
  });
  const table = [];
  const text = new Set();
  if (count >= 5) table.push("data");
  if (count >= 7) {
    table.push("wide");
    for (let index = 0; index < count; index++) if (Math.max(...body.map((row) => row[index]?.text.length ?? 0)) > TEXT_COLUMN) text.add(index);
  }
  if (rowHeaders && count >= 5 && Math.max(...firsts.map((cell) => cell.text.length)) <= PIN_NAME_MAX) table.push("pin");
  return { rowHeaders, columns, table, text };
}

const marked = new Marked({ gfm: true, breaks: false, renderer });

/** Plain text of inline tokens (links keep their text, code keeps its text, formatting is dropped). */
export function plainInline(tokens = []) {
  return tokens.map((token) => {
    if (token.tokens) return plainInline(token.tokens);
    if (token.type === "codespan" || token.type === "text" || token.type === "escape") return decodeEntities(token.text);
    if (token.type === "br") return " ";
    return decodeEntities(token.raw ?? "");
  }).join("");
}

/**
 * Lexes a Markdown file and annotates it: every heading gets its GitHub id from the shared anchors module (the build fails
 * if marked and that module disagree on the headings), every ts/js code block its index in the file (as
 * docs/validation/documentation-fragments.json counts them).
 */
export function loadDocument(path, text) {
  const tokens = marked.lexer(text);
  const expected = sharedHeadings(text);
  const found = [];
  let codeIndex = 0;
  marked.walkTokens(tokens, (token) => {
    if (token.type === "heading") found.push(token);
    if (token.type === "code" && /^(ts|typescript|js|javascript)$/u.test((token.lang ?? "").split(/\s/u)[0])) token._codeIndex = codeIndex++;
  });
  if (found.length !== expected.length) {
    throw new Error(`${path}: marked finds ${found.length} headings, scripts/lib/anchors.mjs ${expected.length}`);
  }
  found.forEach((token, index) => {
    const id = expected[index].id;
    if (!id.startsWith(headingSlug(token.text)) || expected[index].level !== token.depth) {
      throw new Error(`${path}: heading ${JSON.stringify(token.text)} disagrees with scripts/lib/anchors.mjs (${expected[index].text})`);
    }
    token._id = id;
  });
  const title = tokens.find((token) => token.type === "heading" && token.depth === 1);
  const sections = [];
  const preamble = [];
  for (const token of tokens) {
    if (token.type === "heading" && token.depth === 2) sections.push({ heading: token, id: token._id, title: plainInline(token.tokens), tokens: [] });
    else if (sections.length) sections.at(-1).tokens.push(token);
    else preamble.push(token);
  }
  return {
    path,
    text,
    tokens,
    title: title ? plainInline(title.tokens) : undefined,
    titleToken: title,
    headings: found.map((token) => ({ depth: token.depth, id: token._id, text: plainInline(token.tokens) })),
    preamble,
    sections
  };
}

/** Every heading id inside a list of tokens (nested tokens included). */
export function idsIn(tokens) {
  const ids = [];
  marked.walkTokens(tokens, (token) => {
    if (token.type === "heading") ids.push(token._id);
  });
  return ids;
}

/** Every ts/js code block index inside a list of tokens. */
export function codeIndicesIn(tokens) {
  const indices = [];
  marked.walkTokens(tokens, (token) => {
    if (token._codeIndex !== undefined) indices.push(token._codeIndex);
  });
  return indices;
}

/** The first paragraph's plain text in a list of tokens, or undefined. */
export function firstParagraph(tokens) {
  const paragraph = tokens.find((token) => token.type === "paragraph");
  return paragraph ? plainInline(paragraph.tokens) : undefined;
}

const DEFAULT_LABELS = { ts: "Example code", typescript: "Example code", js: "Example code", javascript: "Example code", sh: "Command", bash: "Command", json: "Data", text: "Text" };

/**
 * Renders block tokens to HTML.
 * @param {object[]} tokens
 * @param {{ from: string, links: import("./links.mjs").LinkMap, shift?: number, exportKinds?: Map<string, string>,
 *   codeLabel?: (lang: string) => string, figures?: (index: number) => string | undefined, state?: object }} options
 *   `state` carries the per-page counters across several calls for one page.
 */
export function renderTokens(tokens, options) {
  const state = options.state ?? newRenderState();
  context = {
    from: options.from,
    shift: options.shift ?? 0,
    exportKinds: options.exportKinds,
    codeLabel: options.codeLabel ?? ((lang) => DEFAULT_LABELS[lang] ?? "Code"),
    figures: options.figures,
    link: (href) => options.links.resolve(href, options.from),
    regions: state.regions,
    lastHeading: state.lastHeading,
    tables: state.tables
  };
  try {
    return marked.parser(tokens);
  } finally {
    state.tables = context.tables;
    state.lastHeading = context.lastHeading;
    context = null;
  }
}

/** Renders inline Markdown (a sentence of site-only text or a card label) with the same link rules. */
export function renderInline(text, options) {
  const state = newRenderState();
  context = { from: options.from, shift: 0, link: (href) => options.links.resolve(href, options.from), regions: state.regions, tables: 0, codeLabel: () => "Code" };
  try {
    return marked.parseInline(text);
  } finally {
    context = null;
  }
}

/** Fresh per-page counters for region names and table captions. */
export function newRenderState() {
  return { regions: new Map(), tables: 0, lastHeading: undefined };
}

export { marked };
