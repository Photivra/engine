// SPDX-License-Identifier: Apache-2.0

/**
 * Strips comments and indentation from the engine's WGSL shader text (#536), safely by construction.
 *
 * It rewrites only the static text of template literals tagged with a leading `/* wgsl *\/` comment, in TypeScript
 * or JavaScript source, and only in ways that cannot change the WGSL token stream:
 * - a line comment (`//` to the end of the line) is removed;
 * - a block comment (WGSL block comments nest) is replaced by one space;
 * - spaces and tabs at the start and end of each line are removed;
 * - (2.29.0, #658) inside a line, a run of spaces and tabs becomes one space, and that space is removed where it touches an
 *   identifier or number character on one side and a punctuation character on the other, or a bracket, comma or semicolon
 *   (`( ) [ ] { } , ;`) on either side. Neither can join two tokens into one: an identifier or literal cannot continue into
 *   punctuation, no multi-character token begins or ends with a bracket, comma or semicolon, and a space between two other
 *   punctuation characters (as in `a - -b`, `a / *p` or `> =`) always stays, so no operator or comment opener can form.
 *
 * Every newline is kept, so line numbers (and so source maps) of everything after a shader stay exact. (2.29.0, #658) Inside a
 * literal, a newline next to a bracket, comma or semicolon (or an empty line) is moved: the lines are joined and the newlines put
 * back as empty lines just before the next line with an interpolation and before the literal's last line (see joinLines), so the
 * literal keeps its line count and every interpolation stays on its own line. A line that contains a `${…}` interpolation and a comment
 * opener or a backslash is left untouched, so an interpolation can never end up inside or outside a comment differently
 * than written. (2.29.0, #658) Any other interpolation line is tightened by the same rules, piece by piece between its
 * interpolations, and blankspace that touches an interpolation stays as one space, since its text is not known here;
 * columns on such a line move left, so a source map points a few columns early inside its interpolations, never at
 * another line. The first line (after the opening backtick) and the last line (before the closing one) are left
 * untouched too. A backslash (a template escape) may only be removed inside a comment, where its
 * whole escape sequence goes with it; a literal with a backslash in shader code or ending a line is left whole. Expressions inside `${…}` are copied unchanged. WGSL has no string literals, so `//` and `/*`
 * always start comments in shader text.
 *
 * WGSL treats comments and whitespace only as token separators (WGSL §3 "Textual structure": "comments …
 * behave as blankspace"), and every removed run either touches a newline that stays or is replaced by a space, and
 * a newline is moved only from between a bracket, comma or semicolon (or nothing) and its neighbour, so the tokens and their
 * order are unchanged. `wgslTokens()` gives that token stream for tests.
 */

import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";

const TAG = /\/\*\s*wgsl\s*\*\/\s*`/gu;

/**
 * Finds the end of the template literal whose opening backtick is at `open`. Returns the parts: static text chunks
 * (raw source text) and expression source text between them, and the index just past the closing backtick.
 */
function readTemplate(source, open) {
  const chunks = [], expressions = [];
  let i = open + 1, chunkStart = i;
  for (;;) {
    if (i >= source.length) throw new Error("Unterminated template literal at offset " + open + ".");
    const c = source[i];
    if (c === "\\") { i += 2; continue; }
    if (c === "`") { chunks.push(source.slice(chunkStart, i)); return { chunks, expressions, end: i + 1 }; }
    if (c === "$" && source[i + 1] === "{") {
      chunks.push(source.slice(chunkStart, i));
      const exprStart = i + 2, exprEnd = skipExpression(source, exprStart);
      expressions.push(source.slice(exprStart, exprEnd));
      i = exprEnd + 1;
      chunkStart = i;
      continue;
    }
    i++;
  }
}
/** Index of the `}` closing an interpolation that starts at `start`, skipping strings, nested templates and comments. */
function skipExpression(source, start) {
  let depth = 0, i = start;
  while (i < source.length) {
    const c = source[i];
    if (c === "'" || c === "\"") {
      i++;
      while (i < source.length && source[i] !== c) i += source[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "`") { i = readTemplate(source, i).end; continue; }
    if (c === "/" && source[i + 1] === "/") { while (i < source.length && source[i] !== "\n") i++; continue; }
    if (c === "/" && source[i + 1] === "*") { i = source.indexOf("*/", i + 2) + 2; continue; }
    if (c === "{") depth++;
    else if (c === "}") { if (depth === 0) return i; depth--; }
    i++;
  }
  throw new Error("Unterminated interpolation at offset " + start + ".");
}

/** Removes comments from one line of shader text; `state.blockDepth` carries an open block comment across lines. */
function stripCommentsFromLine(line, state) {
  let out = "", i = 0;
  while (i < line.length) {
    if (state.blockDepth > 0) {
      if (line.startsWith("/*", i)) { state.blockDepth++; i += 2; continue; }
      if (line.startsWith("*/", i)) { state.blockDepth--; i += 2; if (state.blockDepth === 0) out += " "; continue; }
      i++;
      continue;
    }
    if (line.startsWith("//", i)) break;
    if (line.startsWith("/*", i)) { state.blockDepth = 1; i += 2; continue; }
    out += line[i];
    i++;
  }
  return out;
}

/**
 * Removes blankspace inside one line where, for valid WGSL, it cannot separate two tokens (see the module comment): next to an
 * identifier or number character on one side and punctuation on the other, or next to a bracket, comma or semicolon.
 */
function tighten(line) {
  return line.replace(/[ \t]+/gu, " ")
    .replace(/([A-Za-z0-9_]) (?=[^A-Za-z0-9_ ])/gu, "$1").replace(/([^A-Za-z0-9_ ]) (?=[A-Za-z0-9_])/gu, "$1")
    .replace(/([()[\]{},;]) /gu, "$1").replace(/ (?=[()[\]{},;])/gu, "");
}

/**
 * A line with interpolations (sentinels) and no comment opener or backslash: each static piece tightened, the blankspace next to an
 * interpolation kept as one space.
 */
function tightenInterpolated(line) {
  return line.replace(/^[ \t]+|[ \t]+$/gu, "").split(/(\uE000\d+\uE000)/u).map((piece, k, pieces) => {
    if (k % 2 === 1) return piece;
    const lead = k > 0 && /^[ \t]/u.test(piece) ? " " : "", tail = k < pieces.length - 1 && /[ \t]$/u.test(piece) ? " " : "";
    const inner = tighten(piece.replace(/^[ \t]+|[ \t]+$/gu, ""));
    return inner === "" ? lead || tail : lead + inner + tail;
  }).join("");
}

const SENTINEL = (k) => "\uE000" + k + "\uE000";
const HAS_SENTINEL = /\uE000\d+\uE000/u;

/**
 * Minifies the static text of one template literal. `chunks` are raw static texts, `expressions` the interpolation
 * sources. Returns the new literal body (between the backticks), or null to keep it unchanged.
 */
function minifyTemplateBody(chunks, expressions) {
  if (chunks.some((chunk) => chunk.includes("\uE000"))) return null;
  let text = chunks[0];
  for (let k = 0; k < expressions.length; k++) text += SENTINEL(k) + chunks[k + 1];
  const lines = text.split("\n");
  if (lines.length < 3) return null;
  const state = { blockDepth: 0 };
  const out = lines.map((line, index) => {
    const inner = index > 0 && index < lines.length - 1;
    if (inner && state.blockDepth === 0 && HAS_SENTINEL.test(line) && !/\/\/|\/\*|\\/u.test(line)) return tightenInterpolated(line);
    if (!inner || HAS_SENTINEL.test(line)) {
      // Kept as written. A line comment on it ends at its own newline; a block comment on it, or one still open when it
      // starts, could span lines differently from the minified neighbours, so the whole literal is then left unchanged.
      if (state.blockDepth > 0 || line.includes("/*")) state.unsafe = true;
      return line;
    }
    // A backslash may only disappear inside a removed comment, and never as a line continuation (a raw "\\" before
    // the newline): then every escape sequence is either removed whole or kept whole.
    if (/\\[ \t]*$/u.test(line)) state.unsafe = true;
    const kept = tighten(stripCommentsFromLine(line, state).replace(/^[ \t]+|[ \t]+$/gu, ""));
    if (kept.includes("\\")) state.unsafe = true;
    return kept;
  });
  if (state.unsafe || state.blockDepth !== 0) return null;
  return joinLines(out).replace(/\uE000(\d+)\uE000/gu, (_, k) => "${" + expressions[Number(k)] + "}");
}

/** A bracket, comma or semicolon: no WGSL token begins or ends with one, so nothing is needed between it and its neighbour. */
const SEPARATOR = /[()[\]{},;]/u;

/**
 * (2.29.0, #658) Joins the minified lines of one literal where the newline cannot separate two tokens: a line onto the one before it
 * when that ends with a bracket, comma or semicolon, the line starts with one, or either is empty. The first line, the last line,
 * a line with an interpolation and the line after it are never joined, so text kept as written (which may end in a line comment)
 * never runs on. The newlines a run of joined lines removes are put back, as empty lines, just before the next line with an
 * interpolation and before the last line: the literal keeps its line count, and every interpolation its line.
 */
function joinLines(lines) {
  let text = lines[0], line = "", removed = 0;
  for (let i = 1; i < lines.length; i++) {
    const next = lines[i], interpolated = HAS_SENTINEL.test(next), last = i === lines.length - 1;
    const free = i > 1 && !last && !interpolated && !HAS_SENTINEL.test(lines[i - 1]) &&
      (line === "" || next === "" || SEPARATOR.test(line[line.length - 1]) || SEPARATOR.test(next[0]));
    if (free) { text += next; line += next; removed++; continue; }
    if (interpolated || last) { text += "\n".repeat(removed); removed = 0; }
    text += "\n" + next;
    line = next;
  }
  return text;
}

/**
 * Minifies every `/* wgsl *\/`-tagged template literal in `source`. Returns the new source and a report of the
 * literals found, minified and kept (with the static texts before and after, for tests). (2.30.0, #658) With `renames` (the map
 * {@link wgslRenames} gives), the shaders' own names are renamed first; `minified` is then the renamed text, minified or kept.
 */
export function minifyWgslTemplates(source, renames) {
  const literals = [];
  let out = "", last = 0;
  TAG.lastIndex = 0;
  for (let match; (match = TAG.exec(source));) {
    const open = match.index + match[0].length - 1;
    const { chunks: written, expressions, end } = readTemplate(source, open);
    const chunks = renames ? renameChunks(written, renames) : written;
    const body = minifyTemplateBody(chunks, expressions);
    const original = source.slice(open + 1, end - 1);
    const renamed = chunks === written ? original : chunks.map((chunk, k) => k < expressions.length ? chunk + "${" + expressions[k] + "}" : chunk).join("");
    literals.push({ offset: open, original, minified: body ?? renamed, kept: body === null, expressions });
    out += source.slice(last, open + 1) + (body ?? renamed);
    last = end - 1;
    TAG.lastIndex = end;
  }
  out += source.slice(last);
  return { code: out, literals };
}

/**
 * WGSL's syntactic tokens of more than one character (WGSL §3.5 "Syntactic Tokens"), longest first: the lexer takes the longest
 * match. `>>`, `>=` and `>>=` are listed although template-list discovery (WGSL §3.9) may split them in the parser: the minifier
 * never joins or splits two punctuation characters, so a lexical stream that takes them whole compares the same either way.
 */
const MULTI_CHARACTER_TOKENS = ["<<=", ">>=", "&&", "||", "->", "<=", ">=", "==", "!=", "<<", ">>", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^="];
/** Identifiers (ASCII; the engine's shaders use no other), and decimal and hexadecimal int and float literals with their suffixes (WGSL §3.6, §5.2). */
const WORD = /[A-Za-z_][A-Za-z0-9_]*|0[xX](?:[0-9a-fA-F]*\.[0-9a-fA-F]+|[0-9a-fA-F]+\.?)(?:[pP][+-]?[0-9]+)?[fhiu]?|(?:[0-9]*\.[0-9]+|[0-9]+\.?)(?:[eE][+-]?[0-9]+)?[fhiu]?/uy;

/**
 * The WGSL token stream of shader text (2.29.0, #658: a lexer, so that blankspace the minifier removes between two tokens cannot
 * hide a change): comments removed (block comments nest) and blankspace skipped (WGSL §3: both only separate tokens), then the
 * longest identifier, literal or syntactic token at each position. An interpolation (`${…}` in a literal body) is one token.
 * Used by tests and the build to show that minification changes no token.
 */
export function wgslTokens(body) {
  const tokens = [];
  const state = { blockDepth: 0 };
  let text = "";
  for (const line of body.split("\n")) text += stripCommentsFromLine(line, state) + "\n";
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") { i++; continue; }
    if (c === "$" && text[i + 1] === "{") { const end = skipExpression(text, i + 2) + 1; tokens.push(text.slice(i, end)); i = end; continue; }
    WORD.lastIndex = i;
    const word = WORD.exec(text);
    if (word) { tokens.push(word[0]); i += word[0].length; continue; }
    const multi = MULTI_CHARACTER_TOKENS.find((t) => text.startsWith(t, i));
    tokens.push(multi ?? c);
    i += multi ? multi.length : 1;
  }
  return tokens;
}

/**
 * A Vite/Vitest plugin that applies {@link minifyWgslTemplates} to `src/` TypeScript, with (2.30.0, #658) the renames of
 * {@link wgslRenames}, so tests and bundles run the shipped shader text.
 */
export function wgslMinifyPlugin() {
  let renames, newNames;
  return {
    name: "photivra-wgsl-minify",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]src[\\/].*\.ts$/u.test(id) || !code.includes("wgsl")) return null;
      renames ??= wgslRenames();
      newNames ??= new Set(renames.values());
      const { code: next, literals } = minifyWgslTemplates(code, renames);
      // The map is read once per process, so that every module gets the same one. A shader edited while the process runs (watch
      // mode) can then use a word that the map already gave out as a new name; the two would become one name. Stop instead.
      for (const { original } of literals) {
        const clash = (original.match(IDENTIFIER) ?? []).find((word) => newNames.has(word));
        if (clash !== undefined) throw new Error(`${id}: the shader word "${clash}" is a new name of the WGSL rename map, which was read before this file changed; restart the run`);
      }
      return literals.length === 0 ? null : { code: next, map: null };
    }
  };
}

/*
 * (2.30.0, #658) One global rename of the shaders' own names. Every name a `/* wgsl *\/` literal of `src/` declares (a function,
 * struct, alias, constant, variable or parameter) gets one shorter name, the same in every literal, so shaders that the engine
 * assembles from several literals stay consistent. The rename is one-to-one and every new name is fresh: it is no word of any
 * literal, no word kept below and no WGSL keyword, reserved word or predeclared name. So renaming changes no scope and no
 * reference, and the shipped tokens map back to the source's tokens exactly through the inverse map (the tests check that).
 * A name is kept as written when the text it is in can be read or built by code rather than by WGSL:
 * - every identifier-shaped word in an untagged string, template or regular expression of `src/` (code may build, search or
 *   edit shader text with it, as the engine's text anchors do), and the anchors themselves ({@link WGSL_TEXT_ANCHOR_WORDS});
 * - a word glued to an interpolation (`d_mul_${path}`), and every name that a glued word, or the end of a string next to a `+`
 *   or an interpolation in `src/gpu/` (where the engine builds its shader text), could begin or end: `"d_mul_" + path` builds
 *   `d_mul_dekker` at run time;
 * - a swizzle (`.xy`, `.rgba`) and a field of a built-in result structure (`.fract`, `.old_value`) after `.`, and every word
 *   after `@` (an attribute). Other words after `.` are the fields of the engine's own structures and are renamed with their
 *   declarations, like every other occurrence of the name;
 * - every word of a literal that cannot be read safely (a backslash in shader code, an interpolation inside a comment).
 * WGSL's keywords, reserved words and predeclared names (types, built-in functions and values, enumerants) are never renamed,
 * so a shader that names a local like a built-in cannot rename the built-in in another shader.
 */

/** WGSL keywords, reserved words (WGSL §15) and predeclared names (types, built-in functions, built-in values, enumerants, attributes). */
const WGSL_WORDS = new Set(`alias break case const const_assert continue continuing default diagnostic discard else enable false fn for if let loop
  override requires return struct switch true var while
  NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield
  coherent column_major common compile compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote
  demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough filter final finally friend from fxgroup get goto
  groupshared highp impl implements import inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut
  mutable namespace new nil noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset
  partition pass patch pixelfragment precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast
  require resource restrict self set shared signed sizeof smooth snorm static static_assert static_cast std subroutine super target template
  this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl
  where with writeonly yield
  bool f16 f32 i32 u32 vec2 vec3 vec4 mat2x2 mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4 atomic array ptr sampler sampler_comparison
  texture_1d texture_2d texture_2d_array texture_3d texture_cube texture_cube_array texture_multisampled_2d texture_depth_multisampled_2d
  texture_external texture_storage_1d texture_storage_2d texture_storage_2d_array texture_storage_3d texture_depth_2d texture_depth_2d_array
  texture_depth_cube texture_depth_cube_array
  vec2i vec3i vec4i vec2u vec3u vec4u vec2f vec3f vec4f vec2h vec3h vec4h mat2x2f mat2x3f mat2x4f mat3x2f mat3x3f mat3x4f mat4x2f mat4x3f
  mat4x4f mat2x2h mat2x3h mat2x4h mat3x2h mat3x3h mat3x4h mat4x2h mat4x3h mat4x4h
  read write read_write function private workgroup uniform storage handle
  rgba8unorm rgba8snorm rgba8uint rgba8sint rgba16unorm rgba16snorm rgba16uint rgba16sint rgba16float rg8unorm rg8snorm rg8uint rg8sint
  rg16unorm rg16snorm rg16uint rg16sint rg16float r32uint r32sint r32float rg32uint rg32sint rg32float rgba32uint rgba32sint rgba32float
  bgra8unorm r8unorm r8snorm r8uint r8sint r16unorm r16snorm r16uint r16sint r16float rgb10a2unorm rgb10a2uint rg11b10ufloat
  perspective linear flat center centroid sample first either
  vertex_index instance_index position front_facing frag_depth sample_index sample_mask local_invocation_id local_invocation_index
  global_invocation_id workgroup_id num_workgroups subgroup_invocation_id subgroup_size subgroup_id num_subgroups primitive_index clip_distances
  error warning info off derivative_uniformity subgroup_uniformity dual_source_blending subgroups
  readonly_and_readwrite_storage_textures packed_4x8_integer_dot_product unrestricted_pointer_parameters pointer_composite_access
  align binding blend_src builtin compute fragment group id interpolate invariant location must_use size vertex workgroup_size
  bitcast all any select arrayLength abs acos acosh asin asinh atan atanh atan2 ceil clamp cos cosh countLeadingZeros countOneBits
  countTrailingZeros cross degrees determinant distance dot dot4U8Packed dot4I8Packed exp exp2 extractBits faceForward firstLeadingBit
  firstTrailingBit floor fma fract frexp insertBits inverseSqrt ldexp length log log2 max min mix modf normalize pow quantizeToF16 radians
  reflect refract reverseBits round saturate sign sin sinh smoothstep sqrt step tan tanh transpose trunc dpdx dpdxCoarse dpdxFine dpdy
  dpdyCoarse dpdyFine fwidth fwidthCoarse fwidthFine textureDimensions textureGather textureGatherCompare textureLoad textureNumLayers
  textureNumLevels textureNumSamples textureSample textureSampleBias textureSampleCompare textureSampleCompareLevel textureSampleGrad
  textureSampleLevel textureSampleBaseClampToEdge textureStore textureBarrier atomicLoad atomicStore atomicAdd atomicSub atomicMax atomicMin
  atomicAnd atomicOr atomicXor atomicExchange atomicCompareExchangeWeak pack4x8snorm pack4x8unorm pack4xI8 pack4xU8 pack4xI8Clamp
  pack4xU8Clamp pack2x16snorm pack2x16unorm pack2x16float unpack4x8snorm unpack4x8unorm unpack4xI8 unpack4xU8 unpack2x16snorm
  unpack2x16unorm unpack2x16float storageBarrier workgroupBarrier workgroupUniformLoad subgroupAdd subgroupAll subgroupAnd subgroupAny
  subgroupBallot subgroupBroadcast subgroupBroadcastFirst subgroupElect subgroupExclusiveAdd subgroupExclusiveMul subgroupInclusiveAdd
  subgroupInclusiveMul subgroupMax subgroupMin subgroupMul subgroupOr subgroupShuffle subgroupShuffleDown subgroupShuffleUp subgroupShuffleXor
  subgroupXor quadBroadcast quadSwapDiagonal quadSwapX quadSwapY`.split(/\s+/u));

/**
 * The words the engine edits its own shader text by (the anchors of test/wgsl-minify.test.ts): `params.`, `aux[`, `flagged`,
 * `fn material(`, `margin(`, `d_mul_PRODUCT_PATH` and `BARRIER_ZERO`. They are also in the strings and regular expressions that
 * use them; this list keeps them even if that code changes.
 */
export const WGSL_TEXT_ANCHOR_WORDS = Object.freeze(["params", "aux", "flagged", "material", "margin", "d_mul_PRODUCT_PATH", "BARRIER_ZERO"]);

const IDENTIFIER = /[A-Za-z_][A-Za-z0-9_]*/gu;
const DECLARING = new Set(["fn", "let", "var", "const", "struct", "alias", "override"]);
const NUMBER_SUFFIX = /^[fhiu]$/u;
/** Members WGSL defines: swizzles (WGSL §8.5.1) and the fields of `frexp`, `modf` and `atomicCompareExchangeWeak` results. */
const BUILT_IN_MEMBER = /^(?:[xyzw]{1,4}|[rgba]{1,4}|fract|whole|exp|old_value|exchanged)$/u;

/**
 * Shader text with its comments (block comments nest) replaced by spaces, keeping every newline and every interpolation
 * sentinel, so offsets are unchanged; null when a sentinel is inside a comment.
 */
function blankComments(text) {
  let out = "", depth = 0;
  for (let i = 0; i < text.length;) {
    if (depth > 0 || text.startsWith("//", i) || text.startsWith("/*", i)) {
      if (depth === 0 && text.startsWith("//", i)) {
        for (; i < text.length && text[i] !== "\n"; i++) { if (text[i] === "\uE000") return null; out += " "; }
        continue;
      }
      if (text.startsWith("/*", i)) { depth++; out += "  "; i += 2; continue; }
      if (text.startsWith("*/", i)) { depth--; out += "  "; i += 2; continue; }
      if (text[i] === "\uE000") return null;
      out += text[i] === "\n" ? "\n" : " ";
      i++;
      continue;
    }
    out += text[i];
    i++;
  }
  return out;
}

/**
 * The identifiers of one literal's shader code (its static chunks joined by an interpolation sentinel), each with its offset,
 * whether WGSL names it (an attribute after `@`, a swizzle or built-in field after `.`), whether it touches an interpolation
 * (start or end), and whether it is declared there. Null when
 * the literal cannot be read safely: a sentinel character in its text, an interpolation inside a comment or a backslash in code.
 */
function literalIdentifiers(chunks) {
  if (chunks.some((chunk) => chunk.includes("\uE000"))) return null;
  const joined = chunks.join("\uE000");
  const code = blankComments(joined);
  if (code === null || code.includes("\\")) return null;
  const tokens = [];
  for (let i = 0; i < code.length;) {
    const c = code[i];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") { i++; continue; }
    WORD.lastIndex = i;
    const word = WORD.exec(code);
    const text = word ? word[0] : c;
    tokens.push({ text, index: i });
    i += text.length;
  }
  const out = [];
  tokens.forEach(({ text, index }, k) => {
    if (!/^[A-Za-z_]/u.test(text)) return;
    const before = tokens[k - 1]?.text ?? "", after = tokens[k + 1]?.text ?? "";
    const gluedStart = code[index - 1] === "\uE000", gluedEnd = code[index + text.length] === "\uE000";
    // `var<storage, read> name`: the name follows the template list that opened right after `var`.
    let afterVarTemplate = false;
    if (before === ">") for (let j = k - 2; j >= 0 && j > k - 8; j--) if (tokens[j].text === "<") { afterVarTemplate = tokens[j - 1]?.text === "var"; break; }
    out.push({ text, index, builtIn: before === "@" || (before === "." && BUILT_IN_MEMBER.test(text)), gluedStart, gluedEnd,
      declared: DECLARING.has(before) || after === ":" || afterVarTemplate });
  });
  return { joined, identifiers: out };
}

/** The static chunks of one literal with the renamed names replaced (the same chunks when nothing is renamed). */
function renameChunks(chunks, renames) {
  const read = literalIdentifiers(chunks);
  if (read === null) return chunks;
  let text = "", at = 0;
  for (const { text: name, index, builtIn, gluedStart, gluedEnd } of read.identifiers) {
    const to = builtIn || gluedStart || gluedEnd ? undefined : renames.get(name);
    if (to === undefined) continue;
    text += read.joined.slice(at, index) + to;
    at = index + name.length;
  }
  return at === 0 ? chunks : (text + read.joined.slice(at)).split("\uE000");
}

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const plans = new Map();

/**
 * The renames of every `/* wgsl *\/` literal of `<root>/src` (the repository by default): a map from each renamed name to its new
 * name. One pre-scan, memoized per root, shared by the Vitest and bundle plugin ({@link wgslMinifyPlugin}), the build
 * (scripts/minify-wgsl-dist.mjs) and the WebGPU suite's page server (test/webgpu/chromium.ts), so all three ship the same text.
 * The map is not read again while the process runs, on purpose: modules transformed earlier keep their names, and two maps in one
 * run could give one new name to two source names. A source change during a watch run therefore uses the map from the start of
 * the run (a new name stays as written; the plugin stops on a word that clashes with a new name); a new run reads it afresh.
 */
export function wgslRenames(root = ROOT) {
  let renames = plans.get(root);
  if (renames === undefined) {
    const walk = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(join(directory, entry.name)) : entry.name.endsWith(".ts") ? [join(directory, entry.name)] : []);
    const files = walk(join(root, "src")).sort().map((path) => ({ path, source: readFileSync(path, "utf8") }));
    renames = planWgslRenames(files, createRequire(join(root, "package.json"))("typescript"));
    plans.set(root, renames);
  }
  return renames;
}

/** {@link wgslRenames} for given files (`{ path, source }`) and the TypeScript module that reads their strings. */
function planWgslRenames(files, ts) {
  const kept = new Set([...WGSL_WORDS, ...WGSL_TEXT_ANCHOR_WORDS]), seen = new Set(), uses = new Map(), declared = new Set();
  const prefixes = new Set(), suffixes = new Set();
  const keepWords = (text) => { for (const word of text.match(IDENTIFIER) ?? []) kept.add(word); };
  const fragment = (text, atEnd) => {
    const word = atEnd ? /[A-Za-z0-9_]+$/u.exec(text) : /^[A-Za-z0-9_]+/u.exec(text);
    if (word && !(!atEnd && NUMBER_SUFFIX.test(word[0]))) (atEnd ? prefixes : suffixes).add(word[0]);
  };
  for (const { path, source } of files) {
    const builds = /[\\/]src[\\/]gpu[\\/]/u.test(path), tagged = new Set();
    if (source.includes("wgsl")) {
      TAG.lastIndex = 0;
      for (let match; (match = TAG.exec(source));) {
        const open = match.index + match[0].length - 1;
        const { chunks, end } = readTemplate(source, open);
        tagged.add(open);
        TAG.lastIndex = end;
        for (const word of source.slice(open, end).match(IDENTIFIER) ?? []) seen.add(word);
        const read = literalIdentifiers(chunks);
        if (read === null) { keepWords(chunks.join(" ")); continue; }
        for (const { text, builtIn, gluedStart, gluedEnd, declared: declares } of read.identifiers) {
          if (builtIn || gluedStart || gluedEnd) kept.add(text);
          if (gluedEnd) prefixes.add(text);
          if (gluedStart && !NUMBER_SUFFIX.test(text)) suffixes.add(text);
          uses.set(text, (uses.get(text) ?? 0) + 1);
          if (declares) declared.add(text);
        }
      }
    }
    // Every word of an untagged string, template or regular expression, and the ends of strings next to an interpolation or a `+`.
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (node) => {
      if ((ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) && tagged.has(node.getStart(file))) {
        if (ts.isTemplateExpression(node)) for (const span of node.templateSpans) visit(span.expression);
        return;
      }
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        keepWords(node.text);
        const parent = node.parent;
        if (builds && parent && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.PlusToken) fragment(node.text, parent.left === node);
      } else if (node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle || node.kind === ts.SyntaxKind.TemplateTail) {
        keepWords(node.text);
        if (builds && node.kind !== ts.SyntaxKind.TemplateTail) fragment(node.text, true);
        if (builds && node.kind !== ts.SyntaxKind.TemplateHead) fragment(node.text, false);
      } else if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        keepWords(node.getText(file).replace(/\\[A-Za-z]/gu, " "));
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  const composed = (name) => [...prefixes].some((p) => name.length > p.length && name.startsWith(p)) ||
    [...suffixes].some((s) => name.length > s.length && name.endsWith(s));
  const names = [...declared].filter((name) => !kept.has(name) && !composed(name));
  // The most text first: the most used and longest names take the shortest new names.
  names.sort((a, b) => uses.get(b) * b.length - uses.get(a) * a.length || (a < b ? -1 : 1));
  const taken = new Set([...seen, ...kept]);
  const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", REST = LETTERS + "0123456789_";
  function* fresh() {
    for (const a of LETTERS) yield a;
    for (const a of LETTERS) for (const b of REST) yield a + b;
    for (const a of LETTERS) for (const b of REST) for (const c of REST) yield a + b + c;
  }
  const pool = fresh(), renames = new Map();
  let next = pool.next().value;
  for (const name of names) {
    while (next !== undefined && taken.has(next)) next = pool.next().value;
    if (next === undefined || next.length >= name.length) continue;
    renames.set(name, next);
    taken.add(next);
    next = pool.next().value;
  }
  return renames;
}
