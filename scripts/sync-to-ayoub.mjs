#!/usr/bin/env node
/**
 * Mirrors all LyricStage source files into the offline Ayoub Edition repository
 * (DALI951/lyricstage-ayoub), flipping only the deterministic edition switches
 * (SOLO_EDITION = true, GITHUB_REPO = 'DALI951/lyricstage-ayoub') while excluding
 * cloud/server-only files, dev caches, local secrets, and preserving Ayoub's
 * README.md and .github/workflows/release.yml.
 *
 * Usage:
 *   node scripts/sync-to-ayoub.mjs [--target ../lyricstage-ayoub]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const DEFAULT_SOURCE = path.resolve(path.dirname(__filename), '..');

const EXCLUDED_PREFIXES = [
  '.git/',
  'cloud/',
  'graphify-out/',
  'node_modules/',
  'data/',
  'dist/',
  'dist-desktop/',
  'dist-extension/',
  'dist-portable/',
  'release-stage/',
  'mobile/build/',
  'mobile/.dart_tool/',
  'mobile/android/.gradle/',
  'mobile/android/app/debug/',
  'mobile/android/app/profile/',
  'mobile/android/app/release/',
];

// Preserved in the target repository (never overwritten or deleted by sync).
const PRESERVED_TARGET_FILES = new Set([
  '.github/workflows/release.yml',
  'README.md',
]);

// Excluded from upstream mirror (never copied into target, deleted if stale).
const EXCLUDED_EXACT_FILES = new Set([
  '.github/workflows/sync-ayoub.yml',
  ...PRESERVED_TARGET_FILES,
]);

const SECRET_PATH_RE =
  /(^|\/)(key\.properties|local\.properties|\.env(\..*)?)$|\.(jks|keystore|p12|pem|key)$/i;

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function isExcludedRelPath(rel) {
  const posix = toPosix(rel).replace(/^\.\//, '');
  if (!posix) return true;
  if (EXCLUDED_EXACT_FILES.has(posix)) return true;
  if (SECRET_PATH_RE.test(posix)) return true;
  for (const prefix of EXCLUDED_PREFIXES) {
    if (posix === prefix.slice(0, -1) || posix.startsWith(prefix)) return true;
  }
  return false;
}

function listSourceFiles(sourceDir) {
  if (fs.existsSync(path.join(sourceDir, '.git'))) {
    try {
      const raw = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        { cwd: sourceDir, maxBuffer: 64 * 1024 * 1024 }
      );
      return raw
        .toString('utf8')
        .split('\0')
        .filter(Boolean)
        .map(toPosix)
        .filter((rel) => !isExcludedRelPath(rel))
        .filter((rel) => {
          const full = path.join(sourceDir, rel);
          return fs.existsSync(full) && fs.statSync(full).isFile();
        });
    } catch {
      // Fall through to filesystem walk if git is unavailable
    }
  }

  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = toPosix(path.relative(sourceDir, abs));
      if (isExcludedRelPath(rel)) continue;
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) out.push(rel);
    }
  };
  walk(sourceDir);
  return out;
}

function isTargetPrunable(rel) {
  const posix = toPosix(rel);
  if (PRESERVED_TARGET_FILES.has(posix)) return false;
  if (
    posix === '.git' ||
    posix.startsWith('.git/') ||
    posix === 'node_modules' ||
    posix.startsWith('node_modules/') ||
    posix === 'data' ||
    posix.startsWith('data/') ||
    posix === 'dist' ||
    posix.startsWith('dist/') ||
    posix === 'dist-desktop' ||
    posix.startsWith('dist-desktop/') ||
    posix === 'dist-extension' ||
    posix.startsWith('dist-extension/') ||
    posix === 'mobile/build' ||
    posix.startsWith('mobile/build/') ||
    posix === 'mobile/.dart_tool' ||
    posix.startsWith('mobile/.dart_tool/') ||
    posix === 'mobile/android/.gradle' ||
    posix.startsWith('mobile/android/.gradle/')
  ) {
    return false;
  }
  return true;
}

function listTargetFiles(targetDir) {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = toPosix(path.relative(targetDir, abs));
      if (!isTargetPrunable(rel)) continue;
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) out.push(rel);
    }
  };
  walk(targetDir);
  return out;
}

function removeEmptyDirs(dir, rootDir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const abs = path.join(dir, entry.name);
    const rel = toPosix(path.relative(rootDir, abs));
    if (!isTargetPrunable(rel)) continue;
    removeEmptyDirs(abs, rootDir);
    try {
      if (fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
    } catch {
      // Ignore busy directories
    }
  }
}

function replaceOrThrow(filePath, search, replacement, label) {
  const original = fs.readFileSync(filePath, 'utf8');
  if (original.includes(search)) {
    const updated = original.replace(search, replacement);
    fs.writeFileSync(filePath, updated, 'utf8');
    return;
  }
  if (original.includes(replacement)) {
    return;
  }
  throw new Error(`Ayoub edition transform failed (${label}): marker not found in ${filePath}`);
}

export function syncToAyoub({
  sourceDir = DEFAULT_SOURCE,
  targetDir = path.resolve(DEFAULT_SOURCE, '..', 'lyricstage-ayoub'),
  ayoubRepo = 'DALI951/lyricstage-ayoub',
} = {}) {
  const srcRoot = path.resolve(sourceDir);
  const dstRoot = path.resolve(targetDir);

  if (!fs.existsSync(path.join(srcRoot, 'package.json'))) {
    throw new Error(`Source repo not found: ${srcRoot}`);
  }
  fs.mkdirSync(dstRoot, { recursive: true });

  const sourceFiles = listSourceFiles(srcRoot);
  const sourceSet = new Set(sourceFiles);

  // 1. Copy every eligible file from upstream LyricStage
  let copied = 0;
  for (const rel of sourceFiles) {
    const src = path.join(srcRoot, rel);
    const dst = path.join(dstRoot, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    copied++;
  }

  // 2. Remove stale files deleted upstream (including cloud/ or graphify-out/ if present)
  let removed = 0;
  for (const rel of listTargetFiles(dstRoot)) {
    if (!sourceSet.has(rel)) {
      fs.unlinkSync(path.join(dstRoot, rel));
      removed++;
    }
  }
  for (const forbiddenDir of ['cloud', 'graphify-out']) {
    const full = path.join(dstRoot, forbiddenDir);
    if (fs.existsSync(full)) {
      fs.rmSync(full, { recursive: true, force: true });
    }
  }
  removeEmptyDirs(dstRoot, dstRoot);

  // 3. Apply deterministic Ayoub Edition switches (strictly verified)
  replaceOrThrow(
    path.join(dstRoot, 'client/src/lib/edition.js'),
    'export const SOLO_EDITION = false;',
    'export const SOLO_EDITION = true;',
    'client SOLO_EDITION'
  );
  replaceOrThrow(
    path.join(dstRoot, 'client/src/lib/edition.js'),
    "export const EDITION_LABEL = 'Standard';",
    "export const EDITION_LABEL = 'Ayoub edition';",
    'client EDITION_LABEL'
  );

  replaceOrThrow(
    path.join(dstRoot, 'server/lib/config.js'),
    'export const SOLO_EDITION = false;',
    'export const SOLO_EDITION = true;',
    'server SOLO_EDITION'
  );
  replaceOrThrow(
    path.join(dstRoot, 'server/lib/config.js'),
    "export const GITHUB_REPO = 'DALI951/lyricstage';",
    `export const GITHUB_REPO = '${ayoubRepo}';`,
    'server GITHUB_REPO'
  );

  replaceOrThrow(
    path.join(dstRoot, 'mobile/lib/services/updater_service.dart'),
    "static const String githubRepo = 'DALI951/lyricstage';",
    `static const String githubRepo = '${ayoubRepo}';`,
    'mobile githubRepo'
  );

  // 4. Final safety invariants
  for (const required of [
    'client/src/components/ApiKeyGate.jsx',
    'packaging/README-AYOUB.txt',
    'package.json',
  ]) {
    if (!fs.existsSync(path.join(dstRoot, required))) {
      throw new Error(`Ayoub sync invariant failed: missing ${required}`);
    }
  }
  if (fs.existsSync(path.join(dstRoot, 'cloud'))) {
    throw new Error('Ayoub sync invariant failed: cloud/ directory must not exist');
  }
  if (fs.existsSync(path.join(dstRoot, '.github/workflows/sync-ayoub.yml'))) {
    throw new Error('Ayoub sync invariant failed: sync-ayoub.yml must not be copied');
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(dstRoot, 'package.json'), 'utf8'));
  return { copied, removed, version: pkg.version, targetDir: dstRoot, ayoubRepo };
}

// CLI entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const args = process.argv.slice(2);
  let targetDir = path.resolve(DEFAULT_SOURCE, '..', 'lyricstage-ayoub');
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--target' && args[i + 1]) {
      targetDir = path.resolve(args[++i]);
    } else if (!args[i].startsWith('-')) {
      targetDir = path.resolve(args[i]);
    }
  }
  const summary = syncToAyoub({ sourceDir: DEFAULT_SOURCE, targetDir });
  console.log(
    `Synced ${summary.copied} files (removed ${summary.removed} stale) into ${summary.targetDir} — LyricStage Ayoub Edition v${summary.version} (${summary.ayoubRepo})`
  );
}
