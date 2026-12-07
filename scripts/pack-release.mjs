#!/usr/bin/env node
// 打包交付物：只含运行所需文件，不含密钥、数据库和开发产物。
// 用法：node scripts/pack-release.mjs [输出目录]
import { cp, mkdir, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = resolve(process.argv[2] ?? join(root, 'release'));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const sha = execSync('git rev-parse --short HEAD', { cwd: root, encoding: 'utf8' }).trim();
const name = `intent-studio-${pkg.version}-${sha}`;
const dest = join(outRoot, name);

await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });

const files = ['README.md', '打开说明.txt', 'package.json'];
const dirs = ['dist', 'deploy', 'scripts'];
for (const file of files) await cp(join(root, file), join(dest, file));
for (const dir of dirs) await cp(join(root, dir), join(dest, dir), { recursive: true });
// 文档只带正式文档，不带 docs/archive 里的历史材料
await mkdir(join(dest, 'docs'), { recursive: true });
for (const doc of await readdir(join(root, 'docs'), { withFileTypes: true })) {
  if (doc.isFile() && doc.name.endsWith('.md')) await cp(join(root, 'docs', doc.name), join(dest, 'docs', doc.name));
}

await mkdir(join(dest, 'apps/server/intent-recognition'), { recursive: true });
for (const item of ['dist', 'package.json']) {
  await cp(join(root, 'apps/server/intent-recognition', item), join(dest, 'apps/server/intent-recognition', item), { recursive: true });
}

await writeFile(join(dest, 'BUILD_INFO.json'), JSON.stringify({
  name,
  version: pkg.version,
  commit: sha,
  builtAt: new Date().toISOString(),
  node: process.version,
  note: '不含 runtime/secrets、runtime/data、node_modules 与开发脚本产物。',
}, null, 2) + '\n');

execSync(`tar -czf ${name}.tar.gz ${name}`, { cwd: outRoot, stdio: 'inherit' });
console.log(`\n交付目录：${dest}`);
console.log(`压缩包：  ${join(outRoot, name + '.tar.gz')}`);
