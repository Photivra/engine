// SPDX-License-Identifier: Apache-2.0
/**
 * Shader-text checks that do not depend on blankspace (2.29.0, #658): the tests import the shipped WGSL, whose minifier removes
 * the blankspace inside a line that cannot separate two tokens, so a test compares WGSL tokens (`wgslTokens`), not characters.
 * Since 2.30.0 (#658) the shipped WGSL also has shorter names (`wgslRenames`); a check compares through the rename map, with the
 * source's names: each new name is fresh and one-to-one, so mapping it back gives the source's tokens exactly.
 */
import { wgslRenames, wgslTokens } from "../../scripts/lib/wgsl-minify.mjs";

let inverse: Map<string, string> | undefined;
/** The new names of the shipped WGSL mapped back to the source's names (the identity on source text). */
const sourceName = (token: string): string => (inverse ??= new Map([...wgslRenames()].map(([from, to]) => [to, from]))).get(token) ?? token;

/** The WGSL tokens of shipped (or source) shader text with the source's names. */
export const wgslSourceTokens = (code: string): string[] => (wgslTokens(code) as string[]).map(sourceName);
/** Shipped (or source) shader text with the source's names: each word that is a new name replaced by the name it renames. */
export const wgslSourceText = (code: string): string => code.replace(/\b[A-Za-z_]\w*\b/gu, sourceName);

/** How often the tokens of `snippet` (source names) appear in the tokens of `code`, contiguous and in order. */
export function wgslCount(code: string, snippet: string): number {
  const haystack = wgslSourceTokens(code), needle = wgslTokens(snippet) as string[];
  let count = 0;
  for (let i = 0; i + needle.length <= haystack.length; i++) if (needle.every((token, k) => haystack[i + k] === token)) count++;
  return count;
}
/** Whether the tokens of `snippet` (source names) appear in the tokens of `code`, contiguous and in order. */
export const wgslIncludes = (code: string, snippet: string): boolean => wgslCount(code, snippet) > 0;
