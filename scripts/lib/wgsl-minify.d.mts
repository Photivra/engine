// SPDX-License-Identifier: Apache-2.0
/** Types of scripts/lib/wgsl-minify.mjs (#536). */
export interface WgslLiteral { offset: number; original: string; minified: string; kept: boolean; expressions: string[] }
export function minifyWgslTemplates(source: string, renames?: ReadonlyMap<string, string>): { code: string; literals: WgslLiteral[] };
export function wgslTokens(body: string): string[];
export function wgslMinifyPlugin(): { name: string; enforce: "pre"; transform(code: string, id: string): { code: string; map: null } | null };
/** (2.30.0, #658) The shaders' renamed names and their new names, from one scan of `<root>/src` (the repository by default). */
export function wgslRenames(root?: string): ReadonlyMap<string, string>;
export const WGSL_TEXT_ANCHOR_WORDS: readonly string[];
