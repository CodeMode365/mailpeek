// Measures what consumers ship: dist/ bundled and minified with esbuild, then gzipped.
// The core is the entry chunk plus anything it imports statically; SMTP and Gravatar
// are dynamic imports and land in their own lazy chunks.
import { execSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['dist/index.js'],
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  minify: true,
  write: false,
  metafile: true,
  outdir: 'size-out',
  logLevel: 'error',
});

const outputs = result.metafile.outputs;
const files = new Map(result.outputFiles.map((f) => [f.path.slice(f.path.indexOf('size-out')), f.contents]));
const sizeOf = (path) => {
  const bytes = files.get(path);
  return { min: bytes.length, gz: gzipSync(bytes, { level: 9 }).length };
};
const label = (path) =>
  Object.keys(outputs[path].inputs)
    .filter((i) => i.startsWith('dist/'))
    .map((i) => i.replace(/^dist\//, ''))
    .join(', ');

const entry = Object.keys(outputs).find((p) => outputs[p].entryPoint);
const core = new Set([entry]);
for (const p of core) for (const i of outputs[p].imports) if (i.kind === 'import-statement' && outputs[i.path]) core.add(i.path);

const kb = (n) => `${(n / 1024).toFixed(2)} KB`;
let coreGz = 0;
let coreMin = 0;
for (const p of Object.keys(outputs).filter((p) => p.endsWith('.js'))) {
  const { min, gz } = sizeOf(p);
  const isCore = core.has(p);
  if (isCore) [coreMin, coreGz] = [coreMin + min, coreGz + gz];
  console.log(`${isCore ? 'core' : 'lazy'}  ${kb(min).padStart(9)} min  ${kb(gz).padStart(9)} min+gz  ${label(p)}`);
}
console.log(`\ncore total: ${kb(coreMin)} min, ${kb(coreGz)} min+gz (target < 15 KB min+gz)`);

const [pack] = JSON.parse(execSync('npm pack --dry-run --json --ignore-scripts', { encoding: 'utf8' }));
console.log(`npm tarball: ${kb(pack.size)} packed, ${kb(pack.unpackedSize)} unpacked, ${pack.entryCount} files`);
