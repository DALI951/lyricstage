#!/usr/bin/env node
/**
 * Builds the tiny hot-delta update artifacts (`dist/delta-manifest.json` +
 * `dist/lyricstage-hot-patch.zip`, ~350–500 KB) containing ONLY app code
 * (package.json, server/, client/dist/, extension/) so Windows PC installs can
 * auto-update changed files silently in <1s with ZERO UAC and ZERO 110MB EXE re-download.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { computeDepsHash } from '../server/lib/hot-updater.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT, 'dist');
const INCLUDE_DIRS = ['server', 'client/dist', 'extension'];
const INCLUDE_FILES = ['package.json'];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toLowerCase();
}

function collectFiles(dirAbs, relPrefix, out) {
  if (!fs.existsSync(dirAbs)) return;
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    const abs = path.join(dirAbs, entry.name);
    const rel = `${relPrefix}/${entry.name}`.replace(/\\/g, '/');
    if (entry.isDirectory()) {
      collectFiles(abs, rel, out);
    } else if (entry.isFile()) {
      out.push({ rel, abs });
    }
  }
}

export function buildHotPatch({ rootDir = ROOT, outDir = DIST_DIR } = {}) {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const depsHash = computeDepsHash(pkg);

  const entries = [];
  for (const rel of INCLUDE_FILES) {
    const abs = path.join(rootDir, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      entries.push({ rel, abs });
    }
  }
  for (const dirRel of INCLUDE_DIRS) {
    collectFiles(path.join(rootDir, dirRel), dirRel, entries);
  }
  entries.sort((a, b) => a.rel.localeCompare(b.rel));

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-hot-patch-'));
  try {
    // Write runtime-clean package.json (matching electron-builder's app.asar) so
    // hot-overlay package.json matches bundled depsHash even on older runtime checks.
    const runtimePkg = {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      main: pkg.main,
      type: pkg.type,
      dependencies: pkg.dependencies || {},
    };
    const runtimePkgJson = JSON.stringify(runtimePkg, null, 2) + '\n';
    const runtimePkgBuf = Buffer.from(runtimePkgJson, 'utf8');

    const files = {};
    let totalRawBytes = 0;
    for (const e of entries) {
      const dst = path.join(stageDir, e.rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (e.rel === 'package.json') {
        fs.writeFileSync(dst, runtimePkgBuf);
        files[e.rel] = {
          sha256: crypto.createHash('sha256').update(runtimePkgBuf).digest('hex').toLowerCase(),
          size: runtimePkgBuf.length,
        };
        totalRawBytes += runtimePkgBuf.length;
      } else {
        fs.copyFileSync(e.abs, dst);
        const stat = fs.statSync(e.abs);
        files[e.rel] = {
          sha256: sha256File(e.abs),
          size: stat.size,
        };
        totalRawBytes += stat.size;
      }
    }

    const manifest = {
      schema: 1,
      version: String(pkg.version || '0.0.0'),
      depsHash,
      generatedAt: new Date().toISOString(),
      fileCount: entries.length,
      totalRawBytes,
      files,
    };

    fs.mkdirSync(outDir, { recursive: true });
    const manifestOutPath = path.join(outDir, 'delta-manifest.json');
    const zipOutPath = path.join(outDir, 'lyricstage-hot-patch.zip');
    const manifestText = JSON.stringify(manifest, null, 2) + '\n';
    fs.writeFileSync(manifestOutPath, manifestText, 'utf8');
    fs.writeFileSync(path.join(stageDir, 'delta-manifest.json'), manifestText, 'utf8');

    if (fs.existsSync(zipOutPath)) fs.unlinkSync(zipOutPath);
    if (process.platform === 'win32') {
      const esc = (p) => p.replace(/'/g, "''");
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Compress-Archive -Path '${esc(stageDir)}\\*' -DestinationPath '${esc(zipOutPath)}' -CompressionLevel Optimal -Force`,
        ],
        { stdio: 'inherit' }
      );
    } else {
      execFileSync('zip', ['-r', '-9', '-q', zipOutPath, '.'], { cwd: stageDir, stdio: 'inherit' });
    }

    const zipSize = fs.statSync(zipOutPath).size;
    return {
      version: manifest.version,
      depsHash,
      fileCount: entries.length,
      totalRawBytes,
      zipSize,
      manifestPath: manifestOutPath,
      zipPath: zipOutPath,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const res = buildHotPatch();
  console.log(
    `Built hot-delta patch v${res.version}: ${res.fileCount} files (${(res.zipSize / 1024).toFixed(1)} KB zip, depsHash=${res.depsHash.slice(0, 12)})`
  );
}
