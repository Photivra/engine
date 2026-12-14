// SPDX-License-Identifier: Apache-2.0

/**
 * The TypeScript and JavaScript code blocks of a Markdown file, shared by `docs:check` (scripts/check-release-docs.mjs) and
 * the packed-consumer check (scripts/check-release-consumer.mjs), so both number a file's blocks the same way (the block
 * indexes of docs/validation/documentation-fragments.json). A fence may be indented, as in a list item: its closing fence
 * has the same indentation, and that indentation is removed from the code. Before 2.31.0 an indented block was closed by the
 * next unindented fence of any language, so a `formula` block after it (#835) turned the prose between into "code" (#912).
 * @param {string} text
 * @returns {{ index: number, offset: number, code: string }[]}
 */
export function codeBlocks(text) {
  const blocks = [];
  for (const match of text.matchAll(/^( *)```(?:ts|typescript|js|javascript)\n([\s\S]*?)\n\1```$/gmu)) {
    const indent = match[1], code = indent ? match[2].split("\n").map((line) => line.startsWith(indent) ? line.slice(indent.length) : line).join("\n") : match[2];
    blocks.push({ index: blocks.length, offset: match.index, code });
  }
  return blocks;
}
