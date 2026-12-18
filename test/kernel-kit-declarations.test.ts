// SPDX-License-Identifier: Apache-2.0
/**
 * #960: the kernel kit's published declarations type-check with lib es2022 alone (no DOM, no Node types), as
 * `npm run release:consumer-check` requires of the package. The kit's module exports were typed with the `WebAssembly`
 * namespace, which only the DOM lib declares; `createKit` is exported, so that type reached `dist/kernels/kernel-kit.d.ts`.
 */
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { resolve } from "node:path";

const SOURCE = resolve(import.meta.dirname, "../src/kernels/kernel-kit.ts");

/** The declarations TypeScript emits for the kit and the modules it imports, by file name. */
function emittedDeclarations(): Map<string, string> {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, lib: ["lib.es2023.d.ts", "lib.dom.d.ts"], module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true, declaration: true, emitDeclarationOnly: true, types: [], outDir: "/out", rootDir: resolve(import.meta.dirname, "../src") };
  const files = new Map<string, string>();
  const host = ts.createCompilerHost(options);
  host.writeFile = (name, text): void => { files.set(name, text); };
  const result = ts.createProgram([SOURCE], options, host).emit();
  expect(result.diagnostics).toEqual([]);
  return files;
}

describe("the kernel kit's declarations (#960)", () => {
  it("type-check with lib es2022 alone, where the WebAssembly namespace does not exist", () => {
    const files = emittedDeclarations();
    expect(files.has("/out/kernels/kernel-kit.d.ts")).toBe(true);
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, lib: ["lib.es2022.d.ts"], module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true, noEmit: true, types: [], skipLibCheck: false };
    const host = ts.createCompilerHost(options), readFile = host.readFile.bind(host), fileExists = host.fileExists.bind(host), getSourceFile = host.getSourceFile.bind(host);
    host.readFile = (name): string | undefined => files.get(name) ?? readFile(name);
    host.fileExists = (name): boolean => files.has(name) || fileExists(name);
    host.getSourceFile = (name, version): ts.SourceFile | undefined => files.has(name) ? ts.createSourceFile(name, files.get(name)!, version) : getSourceFile(name, version);
    const program = ts.createProgram(["/out/kernels/kernel-kit.d.ts"], options, host);
    const problems = ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    expect(problems).toEqual([]);
  });
});
