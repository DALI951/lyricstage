/**
 * Zero-UAC, Changed-Files-Only Hot-Delta Updater for LyricStage Windows Desktop.
 *
 * Instead of re-downloading a ~110 MB Electron Setup EXE and triggering UAC on every
 * feature release, this engine downloads only the tiny (~350–500 KB) `lyricstage-hot-patch.zip`
 * + `delta-manifest.json`, compares file SHA-256 hashes, copies ONLY changed/added files
 * into user-writable `%LOCALAPPDATA%\LyricStage\app-live\`, removes stale files, and
 * maintains a zero-UAC NTFS Directory Junction to the bundled `node_modules`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { compareSemver } from './update-downloader.js';

const execFileAsync = promisify(execFile);

export function computeDepsHash(pkg = {}) {
  // Hash ONLY runtime `dependencies` (with electron: '') because electron-builder
  // strips `devDependencies` from packaged `app.asar/package.json`. Keeping the exact
  // `{ dependencies, electron: '' }` shape guarantees 100% match with already-installed
  // v2.8.4+ apps so they self-update silently with zero UAC!
  const deps = pkg?.dependencies || {};
  const sortedDeps = Object.keys(deps)
    .sort()
    .reduce((acc, k) => {
      acc[k] = String(deps[k]);
      return acc;
    }, {});
  const payload = JSON.stringify({
    dependencies: sortedDeps,
    electron: '',
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 24);
}

export function readLocalDepsHash(rootDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    return computeDepsHash(pkg);
  } catch {
    return '';
  }
}

export function resolveHotLiveDir() {
  if (process.env.LYRICSTAGE_HOT_DIR) {
    return path.resolve(process.env.LYRICSTAGE_HOT_DIR);
  }
  const base =
    process.env.LOCALAPPDATA ||
    path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, 'LyricStage', 'app-live');
}

export function resolveExtensionMirrorDir() {
  const base =
    process.env.LOCALAPPDATA ||
    path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, 'LyricStage', 'extension');
}

export function sha256FileSync(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toLowerCase();
}

export function pickHotDeltaAssets(assets = []) {
  const list = Array.isArray(assets) ? assets : [];
  const manifestAsset =
    list.find((a) => /^delta-manifest\.json$/i.test(String(a?.name || ''))) || null;
  const patchZipAsset =
    list.find((a) => /^lyricstage-hot-patch\.zip$/i.test(String(a?.name || ''))) || null;
  return { manifestAsset, patchZipAsset };
}

/**
 * Compares `remoteManifest.files` against the active local directory so we know
 * exactly which files changed, which were deleted, and how many stayed untouched.
 */
export function computeManifestDiff(remoteManifest, currentRootDir, previousManifest = null) {
  const remoteFiles = remoteManifest?.files || {};
  const changedFiles = [];
  const unchangedFiles = [];
  let changedBytes = 0;

  for (const [rel, meta] of Object.entries(remoteFiles)) {
    const cleanRel = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('..')) continue;
    const localPath = path.join(currentRootDir, cleanRel);
    let same = false;
    if (fs.existsSync(localPath)) {
      try {
        const localSha = sha256FileSync(localPath);
        if (localSha === String(meta?.sha256 || '').toLowerCase()) {
          same = true;
        }
      } catch {
        same = false;
      }
    }
    if (same) {
      unchangedFiles.push(cleanRel);
    } else {
      changedFiles.push(cleanRel);
      changedBytes += Number(meta?.size) || 0;
    }
  }

  // Detect files removed in the new release (e.g. old hashed Vite JS/CSS chunks)
  const removedFiles = [];
  const prevFiles = previousManifest?.files || {};
  for (const oldRel of Object.keys(prevFiles)) {
    const cleanOld = oldRel.replace(/\\/g, '/').replace(/^\/+/, '');
    if (cleanOld && !(cleanOld in remoteFiles)) {
      removedFiles.push(cleanOld);
    }
  }

  return {
    changedFiles,
    unchangedFiles,
    removedFiles,
    changedCount: changedFiles.length,
    unchangedCount: unchangedFiles.length,
    removedCount: removedFiles.length,
    changedBytes,
    totalFiles: Object.keys(remoteFiles).length,
  };
}

export function ensureNodeModulesJunction(liveDir, bundledNodeModulesDir) {
  if (!bundledNodeModulesDir || !fs.existsSync(bundledNodeModulesDir)) return false;
  const linkPath = path.join(liveDir, 'node_modules');
  try {
    if (fs.existsSync(linkPath)) {
      const st = fs.lstatSync(linkPath);
      if (st.isSymbolicLink()) {
        const curTarget = path.resolve(fs.readlinkSync(linkPath));
        if (curTarget.toLowerCase() === path.resolve(bundledNodeModulesDir).toLowerCase()) {
          return true;
        }
        fs.unlinkSync(linkPath);
      } else {
        return true;
      }
    }
    fs.symlinkSync(bundledNodeModulesDir, linkPath, 'junction');
    return true;
  } catch {
    return false;
  }
}

export async function extractZipArchive(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    // Prefer built-in Windows 10/11 bsdtar (10x faster than PowerShell Expand-Archive)
    try {
      await execFileAsync('tar.exe', ['-xf', zipPath, '-C', destDir], { timeout: 60000 });
      return;
    } catch {
      const esc = (p) => String(p).replace(/'/g, "''");
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath '${esc(zipPath)}' -DestinationPath '${esc(destDir)}' -Force`,
        ],
        { timeout: 60000 }
      );
      return;
    }
  }
  await execFileAsync('unzip', ['-oq', zipPath, '-d', destDir], { timeout: 60000 });
}

export function readHotReadyMarker(liveDir = resolveHotLiveDir()) {
  const markerPath = path.join(liveDir, '.hot-ready.json');
  try {
    if (!fs.existsSync(markerPath)) return null;
    const data = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    if (!data?.version || !data?.depsHash || data.disabled) return null;
    if (!fs.existsSync(path.join(liveDir, 'server', 'index.js'))) return null;
    if (!fs.existsSync(path.join(liveDir, 'package.json'))) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Verifies every file inside `zipPath` against `remoteManifest.files`, copies ONLY
 * changed/missing files into user-writable `liveDir`, prunes removed files (old Vite
 * chunks), ensures `node_modules` junction, and atomically activates `.hot-ready.json`.
 */
export async function applyHotDeltaPatch({
  zipPath,
  remoteManifest,
  currentRootDir,
  bundledNodeModulesDir = '',
  liveDir = resolveHotLiveDir(),
  extensionMirrorDir = resolveExtensionMirrorDir(),
}) {
  if (!remoteManifest || !remoteManifest.version || !remoteManifest.files) {
    throw new Error('Invalid delta-manifest.json payload.');
  }
  const localDepsHash = readLocalDepsHash(currentRootDir);
  if (localDepsHash && remoteManifest.depsHash && localDepsHash !== remoteManifest.depsHash) {
    throw new Error('Runtime dependencies changed — full installer required.');
  }

  let previousManifest = null;
  const liveManifestPath = path.join(liveDir, 'delta-manifest.json');
  if (fs.existsSync(liveManifestPath)) {
    try {
      previousManifest = JSON.parse(fs.readFileSync(liveManifestPath, 'utf8'));
    } catch {
      previousManifest = null;
    }
  }

  const stageDir = path.join(path.dirname(liveDir), `app-staging-${Date.now()}`);
  try {
    await extractZipArchive(zipPath, stageDir);

    // 1. Verify EVERY file in manifest inside staging BEFORE mutating liveDir
    for (const [rel, meta] of Object.entries(remoteManifest.files)) {
      const cleanRel = rel.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!cleanRel || cleanRel.includes('..')) {
        throw new Error(`Unsafe path in delta manifest: ${rel}`);
      }
      const stagedPath = path.join(stageDir, cleanRel);
      if (!fs.existsSync(stagedPath)) {
        throw new Error(`Missing file in hot patch archive: ${cleanRel}`);
      }
      const actualSha = sha256FileSync(stagedPath);
      if (actualSha !== String(meta?.sha256 || '').toLowerCase()) {
        throw new Error(`SHA-256 mismatch for ${cleanRel}`);
      }
    }

    fs.mkdirSync(liveDir, { recursive: true });

    // 2. Compute diff against liveDir (and against currentRootDir for honest telemetry)
    const liveDiff = computeManifestDiff(remoteManifest, liveDir, previousManifest);
    const activeDiff = computeManifestDiff(remoteManifest, currentRootDir, previousManifest);

    // Copy ONLY files that are missing or changed in liveDir
    for (const rel of liveDiff.changedFiles) {
      const src = path.join(stageDir, rel);
      const dst = path.join(liveDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }

    // Remove deleted files (e.g. previous Vite hashed bundle assets)
    for (const oldRel of liveDiff.removedFiles) {
      const target = path.join(liveDir, oldRel);
      if (fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore
        }
      }
    }

    // Also prune stale Vite hashed assets inside liveDir/client/dist/assets not in remoteManifest
    const assetsDir = path.join(liveDir, 'client', 'dist', 'assets');
    if (fs.existsSync(assetsDir)) {
      const wantedAssets = new Set(
        Object.keys(remoteManifest.files)
          .filter((k) => k.startsWith('client/dist/assets/'))
          .map((k) => path.basename(k))
      );
      for (const f of fs.readdirSync(assetsDir)) {
        if (!wantedAssets.has(f)) {
          try {
            fs.unlinkSync(path.join(assetsDir, f));
          } catch {
            // ignore
          }
        }
      }
    }

    // 3. Save manifest & ensure zero-UAC node_modules junction
    fs.writeFileSync(liveManifestPath, JSON.stringify(remoteManifest, null, 2) + '\n', 'utf8');
    if (bundledNodeModulesDir) {
      ensureNodeModulesJunction(liveDir, bundledNodeModulesDir);
    }

    // 4. Silently mirror updated extension files if user already installed the browser extension
    if (extensionMirrorDir && fs.existsSync(path.join(extensionMirrorDir, '.installed'))) {
      const extSrcDir = path.join(liveDir, 'extension');
      if (fs.existsSync(extSrcDir)) {
        const copyDir = (s, d) => {
          fs.mkdirSync(d, { recursive: true });
          for (const ent of fs.readdirSync(s, { withFileTypes: true })) {
            const sp = path.join(s, ent.name);
            const dp = path.join(d, ent.name);
            if (ent.isDirectory()) copyDir(sp, dp);
            else if (ent.isFile()) fs.copyFileSync(sp, dp);
          }
        };
        try {
          copyDir(extSrcDir, extensionMirrorDir);
          fs.writeFileSync(
            path.join(extensionMirrorDir, '.installed'),
            `${String(remoteManifest.version)}\n`,
            'utf8'
          );
        } catch {
          // non-fatal
        }
      }
    }

    // 5. Atomically write .hot-ready.json marker
    const marker = {
      version: String(remoteManifest.version),
      depsHash: String(remoteManifest.depsHash || localDepsHash),
      appliedAt: Date.now(),
      changedCount: activeDiff.changedCount,
      unchangedCount: activeDiff.unchangedCount,
      removedCount: activeDiff.removedCount,
      changedBytes: activeDiff.changedBytes,
      totalFiles: activeDiff.totalFiles,
    };
    const tmpMarker = path.join(liveDir, `.hot-ready.${Date.now()}.tmp`);
    const finalMarker = path.join(liveDir, '.hot-ready.json');
    fs.writeFileSync(tmpMarker, JSON.stringify(marker, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpMarker, finalMarker);

    return {
      ok: true,
      liveDir,
      version: marker.version,
      changedCount: activeDiff.changedCount,
      unchangedCount: activeDiff.unchangedCount,
      removedCount: activeDiff.removedCount,
      changedBytes: activeDiff.changedBytes,
      totalFiles: activeDiff.totalFiles,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

export function isHotOverlayNewer(bundledVersion, liveDir = resolveHotLiveDir(), bundledDepsHash = '') {
  const marker = readHotReadyMarker(liveDir);
  if (!marker) return null;
  if (bundledDepsHash && marker.depsHash !== bundledDepsHash) return null;
  if (compareSemver(marker.version, bundledVersion) <= 0) return null;
  return marker;
}
