import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Builds the deployable Neon Function directory (server/deploy/api):
 * a prebundled ESM entry plus the native argon2 addon for the Functions
 * runtime (linux-arm64 glibc) and its runtime dependencies.
 *
 * `neon.ts` declares this directory with `bundler: "none"`, so `neon deploy`
 * ships it as-is without staging packages through npm.
 */
const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'server', 'deploy', 'api');
const nodeModules = path.join(outDir, 'node_modules');

await rm(outDir, { recursive: true, force: true });
await mkdir(nodeModules, { recursive: true });

await build({
  entryPoints: [path.join(root, 'server', 'src', 'neonFunction.ts')],
  outfile: path.join(outDir, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  external: ['argon2'],
  logLevel: 'warning',
  banner: {
    js: "import{createRequire}from'module';const require=createRequire(import.meta.url);",
  },
});

const copyPackage = async (name, filter) => {
  const from = path.join(root, 'node_modules', ...name.split('/'));
  const to = path.join(nodeModules, ...name.split('/'));
  await cp(from, to, {
    recursive: true,
    filter: (source) => (filter ? filter(path.relative(from, source).split(path.sep).join('/')) : true),
  });
};

// Only the Functions runtime platform (linux-arm64 glibc) is needed.
await copyPackage('argon2', (relative) => {
  if (relative.startsWith('prebuilds')) {
    return (
      relative === 'prebuilds' ||
      relative === 'prebuilds/linux-arm64' ||
      relative.startsWith('prebuilds/linux-arm64/')
    );
  }
  return ['argon2.cjs', 'package.json', 'LICENSE'].includes(relative) || relative === '';
});
await copyPackage('node-gyp-build');
await copyPackage('@phc/format');

await writeFile(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module', private: true }, null, 2));

console.log(`Built Neon Function at ${path.relative(root, outDir)}`);
