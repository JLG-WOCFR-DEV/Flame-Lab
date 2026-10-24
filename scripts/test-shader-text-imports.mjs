#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API } from 'typescript/sync';
import { createFileSystemLayer, createFileSystemWithLib } from 'typescript/fs';
import { build } from 'vite';
import { shaderTextImportsPlugin } from './shader-text-imports.mjs';

const root = await mkdtemp(join(tmpdir(), 'flame-text-imports-'));
const main = join(root, 'main.ts');
const declaration = join(root, 'imports.d.ts');
const typedImport = 'import shader from "./shader.wgsl" with { type: "text" };';
const source = `${typedImport}\nexport const text: string = shader;`;
const declarations = await readFile(new URL('../src/shaders/text-imports.d.ts', import.meta.url), 'utf8');
const plugin = shaderTextImportsPlugin();
const api = new API();
let snapshot;
try {
  // Parse syntax, including comments and multiline attributes, before Vite strips types.
  const tricky = '// import ignored from "./ignored.wgsl";\n'
    + 'const example = "./example.wgsl";\n'
    + 'import shader /*keep*/ from "./shader.wgsl" with {\n "type": "text",\n};\n'
    + 'export { default as other } from "./other.wgsl" with { type: "text" };';
  const transformed = plugin.transform(tricky, main).code;
  assert.ok(transformed.includes('// import ignored from "./ignored.wgsl";'));
  assert.ok(transformed.includes('const example = "./example.wgsl";'));
  assert.ok(transformed.includes('/*keep*/ from "./shader.wgsl?raw"'));
  assert.ok(transformed.includes('from "./other.wgsl?raw"'));
  assert.equal(transformed.split('\n').length, tricky.split('\n').length);
  assert.doesNotMatch(transformed, /with\s*\{/);
  assert.equal(plugin.transform('const x = "./example.wgsl";', main), null);
  assert.equal(plugin.transform(source, join(root, 'shader.wgsl?raw')), null);
  for (const clause of ['', 'with { type: "json" }', 'with { type: "text", extra: "x" }']) {
    assert.throws(() => plugin.transform(`import s from "./shader.wgsl" ${clause};`, main), /require with/);
  }
  assert.throws(() => plugin.transform('const s = import("./shader.wgsl", { with: { type: "text" } });', main), /static WGSL/);

  // A real semantic contract: the declaration matches only the text attribute,
  // exports string (not any), and leaves previous snapshots unchanged.
  const parsed = api.parseCommandLine([
    '--strict', '--noEmit', '--target', 'es2023', '--module', 'esnext', '--moduleResolution', 'bundler',
  ]);
  assert.deepEqual(parsed.errors, []);
  snapshot = api.createSnapshot({
    fileSystem: createFileSystemWithLib([[main, source], [declaration, declarations]]),
    createPrograms: [{ rootFiles: [main, declaration], compilerOptions: { ...parsed.options, types: [] } }],
  });
  const program = snapshot.operation.createdPrograms[0];
  assert.deepEqual(program.getSyntacticDiagnostics(), []);
  assert.deepEqual(program.getSemanticDiagnostics(), []);
  for (const [changed, code] of [
    [source.replace('text: string', 'text: number'), 2322],
    [source.replace(' with { type: "text" }', ''), 2307],
    [source.replace('type: "text"', 'type: "json"'), 2307],
    [source.replace('shader.wgsl', 'shader.bin'), 2307],
  ]) {
    const next = snapshot.update({
      fileSystem: createFileSystemLayer([[main, changed]]), ensurePrograms: [program.id],
    });
    try {
      const diagnostics = next.getProgram(program.id).getSemanticDiagnostics();
      assert.ok(diagnostics.some((diagnostic) => diagnostic.code === code), JSON.stringify(diagnostics));
      assert.deepEqual(program.getSemanticDiagnostics(), [], 'previous snapshot remains valid');
    } finally {
      next.dispose();
    }
  }

  // Exercise the real raw loader and ES2023 emit; the shader bytes must survive
  // quoting, Unicode, CRLF and template-like text, without browser text modules.
  const shader = '// "quotes" `template` ${literal} é 🔥\r\n@compute @workgroup_size(1) fn main() {}\n';
  await writeFile(main, source);
  await writeFile(join(root, 'shader.wgsl'), shader);
  const config = {
    configFile: false, root, logLevel: 'silent', plugins: [shaderTextImportsPlugin()],
    build: { write: false, target: 'es2023', lib: { entry: main, formats: ['es'] } },
  };
  const result = await build(config);
  const bundle = Array.isArray(result) ? result[0] : result;
  const code = bundle.output.find((output) => output.type === 'chunk' && output.isEntry).code;
  assert.doesNotMatch(code, /with\s*\{|\?raw|from\s*["']/);
  const emitted = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  assert.equal(emitted.text, shader);
  await writeFile(main, source.replace('shader.wgsl', 'missing.wgsl'));
  await assert.rejects(build(config), /missing\.wgsl/);
  console.log('[shader:imports:check] AST lowering, semantic snapshot contracts, exact shader bytes and ES2023 bundling passed.');
} finally {
  plugin.closeBundle();
  snapshot?.dispose();
  api.close();
  await rm(root, { recursive: true, force: true });
}
