import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INSTRUMENT_MODES,
  describeInterval,
  extractChordProgression,
  formatStaffNoteLabel,
  getBassGrooveGuide,
  getChordScaleDegree,
  getGuitarChordVoicing,
  getUkuleleChordVoicing,
  mapMidiToBassFret,
  mapMidiToGuitarFret,
  mapMidiToUkuleleFret,
  mapMidiToViolinPosition,
  noteToSolfege,
  parseChordSymbol,
  parseKeyScale,
} from '../client/src/lib/music-theory.js';
import {
  applyHotDeltaPatch,
  computeDepsHash,
  computeManifestDiff,
  isHotOverlayNewer,
} from '../server/lib/hot-updater.js';
import { buildHotPatch } from '../scripts/build-hot-patch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('parseChordSymbol, parseKeyScale, Roman numerals, Solfege & intervals are musically accurate', () => {
  const am7 = parseChordSymbol('Am7');
  assert.equal(am7.symbol, 'Am7');
  assert.deepEqual(am7.prettyNoteNames, ['A', 'C', 'E', 'G']);
  assert.equal(am7.isMinor, true);

  const fmaj7 = parseChordSymbol('Fmaj7');
  assert.deepEqual(fmaj7.prettyNoteNames, ['F', 'A', 'C', 'E']);

  const key = parseKeyScale('A minor');
  assert.equal(key.label, 'A Minor');
  assert.deepEqual(key.notes, ['A', 'B', 'C', 'D', 'E', 'F', 'G']);

  assert.equal(getChordScaleDegree('Am', 'A minor'), 'i');
  assert.equal(getChordScaleDegree('F', 'A minor'), 'VI');
  assert.equal(getChordScaleDegree('C', 'C major'), 'I');
  assert.equal(getChordScaleDegree('G7', 'C major'), 'V');
  assert.equal(getChordScaleDegree('Am7', 'C major'), 'vi');

  assert.equal(noteToSolfege('C4'), 'Do');
  assert.equal(noteToSolfege('E4'), 'Mi');
  assert.equal(noteToSolfege('G4'), 'Sol');
  assert.equal(noteToSolfege('Bb3'), 'Si♭');

  assert.equal(describeInterval(60, 64), '↑3rd');
  assert.equal(describeInterval(67, 60), '↓5th');
  assert.equal(describeInterval(60, 60), '→');
});

test('6 distinct instrument systems have zero repetition and accurate physical mappings', () => {
  const ids = INSTRUMENT_MODES.map((m) => m.id);
  assert.deepEqual(ids, ['universal', 'piano', 'guitar', 'ukulele', 'bass', 'violin']);

  // Guitar open Am + movable F#m barre
  const amGuitar = getGuitarChordVoicing('Am');
  assert.deepEqual(amGuitar.frets, [-1, 0, 2, 2, 1, 0]);
  const fSharpMinor = getGuitarChordVoicing('F#m');
  assert.equal(fSharpMinor.barre.fret, 2);
  assert.equal(mapMidiToGuitarFret(64).tag, 'e0');

  // Ukulele C major + melody fret
  const cUke = getUkuleleChordVoicing('C');
  assert.deepEqual(cUke.frets, [0, 0, 0, 3]);
  assert.equal(mapMidiToUkuleleFret(69).tag, 'A0');

  // Bass groove root/5th/octave + bass register folding (G1 = E3, 5th D2 = open D0!)
  const bassG = getBassGrooveGuide('G');
  assert.equal(bassG.root.tag, 'E3');
  assert.equal(bassG.fifth.tag, 'D0');
  assert.equal(mapMidiToBassFret(28).tag, 'E0');
  const foldedBass = mapMidiToBassFret(64);
  assert.ok(foldedBass.midi >= 28 && foldedBass.midi <= 55, 'high note folded into bass register');

  // Violin 1st-position fingers (A4 = A0 open, B4 = A1, C5 = A2L, C#5 = A2H)
  assert.equal(mapMidiToViolinPosition(69).tag, 'A0');
  assert.equal(mapMidiToViolinPosition(71).tag, 'A1');
  assert.equal(mapMidiToViolinPosition(72).tag, 'A2L');
  assert.equal(mapMidiToViolinPosition(73).tag, 'A2H');

  // Staff note labels adapt per instrument without repeating identical strings
  assert.equal(formatStaffNoteLabel('E4', { labelMode: 'pitch', instrument: 'guitar' }), 'E4 e0');
  assert.equal(formatStaffNoteLabel('A4', { labelMode: 'solfege', instrument: 'violin' }), 'La A0');

  // Progression deduplicates adjacent repeated chords
  const prog = extractChordProgression([
    { chord: 'Am', startMs: 0 },
    { chord: 'Am', startMs: 2000 },
    { chord: 'F', startMs: 4000 },
    { chord: 'C', startMs: 6000 },
  ]);
  assert.deepEqual(prog.map((p) => p.chord), ['Am', 'F', 'C']);
});

test('NotesStage borderless floating staff replaces white paper & boxes, and extension never auto-opens app tabs', () => {
  const css = fs.readFileSync(path.join(ROOT, 'client/src/styles.css'), 'utf8');
  assert.doesNotMatch(css, /#fcfaf6|#f5f1e8/i, 'White paper staff background must be replaced by open mood stage');
  assert.match(css, /\.staff-sheet-wrap\s*\{[^}]*background:\s*transparent;[^}]*border:\s*none;/s, 'Staff must float directly with no square box');
  assert.match(css, /\.note-cue-card\s*\{[^}]*background:\s*transparent;[^}]*border:\s*none;/s, 'Note cue rows must have no square card box');
  assert.match(css, /\.inst-deck\s*\{[^}]*background:\s*transparent;[^}]*border:\s*none;/s, 'Instrument guide deck must float borderlessly');

  const bgJs = fs.readFileSync(path.join(ROOT, 'extension/background.js'), 'utf8');
  assert.doesNotMatch(bgJs, /autoOpenTab/, 'Extension must never auto-open a browser tab when adding a song');

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.build.nsis.allowElevation, false, 'NSIS must disable UAC elevation');
  assert.equal(pkg.build.nsis.perMachine, false, 'NSIS must install per-user without UAC');
});

test('hot-delta updater builds tiny patch and applies ONLY changed files with SHA-256 verification', async () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricstage-hot-delta-test-'));
  try {
    const fakeSrc = path.join(tmpBase, 'src');
    const outDir = path.join(tmpBase, 'dist');
    const liveDir = path.join(tmpBase, 'app-live');
    fs.mkdirSync(path.join(fakeSrc, 'server'), { recursive: true });
    fs.mkdirSync(path.join(fakeSrc, 'client/dist/assets'), { recursive: true });
    fs.mkdirSync(path.join(fakeSrc, 'extension'), { recursive: true });

    const pkgV1 = {
      name: 'lyricstage',
      version: '2.8.3',
      dependencies: { express: '^5.1.0', multer: '^2.0.1' },
      devDependencies: { electron: '^45.6.1' },
    };
    fs.writeFileSync(path.join(fakeSrc, 'package.json'), JSON.stringify(pkgV1, null, 2));
    fs.writeFileSync(path.join(fakeSrc, 'server/index.js'), 'export const v = 1;\n');
    fs.writeFileSync(path.join(fakeSrc, 'client/dist/index.html'), '<title>v1</title>\n');
    fs.writeFileSync(path.join(fakeSrc, 'client/dist/assets/app-old.js'), 'console.log(1);\n');
    fs.writeFileSync(path.join(fakeSrc, 'extension/manifest.json'), '{"version":"2.8.3"}\n');

    // Seed liveDir with v1 files + an unchanged file
    const builtV1 = buildHotPatch({ rootDir: fakeSrc, outDir });
    const manifestV1 = JSON.parse(fs.readFileSync(builtV1.manifestPath, 'utf8'));
    await applyHotDeltaPatch({
      zipPath: builtV1.zipPath,
      remoteManifest: manifestV1,
      currentRootDir: fakeSrc,
      liveDir,
    });

    // Now produce v2.8.4 changing ONLY server/index.js + new Vite chunk (leaving extension unchanged!)
    const pkgV2 = { ...pkgV1, version: '2.8.4' };
    fs.writeFileSync(path.join(fakeSrc, 'package.json'), JSON.stringify(pkgV2, null, 2));
    fs.writeFileSync(path.join(fakeSrc, 'server/index.js'), 'export const v = 2;\n');
    fs.unlinkSync(path.join(fakeSrc, 'client/dist/assets/app-old.js'));
    fs.writeFileSync(path.join(fakeSrc, 'client/dist/assets/app-new.js'), 'console.log(2);\n');

    const builtV2 = buildHotPatch({ rootDir: fakeSrc, outDir });
    const manifestV2 = JSON.parse(fs.readFileSync(builtV2.manifestPath, 'utf8'));

    // Check diff against previous liveDir: extension/manifest.json & index.html are UNCHANGED!
    const diff = computeManifestDiff(manifestV2, liveDir, manifestV1);
    assert.ok(diff.unchangedCount >= 2, 'unchanged files must be skipped');
    assert.ok(diff.changedFiles.includes('server/index.js'));
    assert.ok(diff.removedFiles.includes('client/dist/assets/app-old.js'));

    const res = await applyHotDeltaPatch({
      zipPath: builtV2.zipPath,
      remoteManifest: manifestV2,
      currentRootDir: liveDir,
      liveDir,
    });
    assert.equal(res.ok, true);
    assert.equal(res.version, '2.8.4');
    assert.equal(fs.existsSync(path.join(liveDir, 'client/dist/assets/app-old.js')), false, 'stale old chunk removed');
    assert.equal(fs.existsSync(path.join(liveDir, 'client/dist/assets/app-new.js')), true);
    assert.equal(fs.readFileSync(path.join(liveDir, 'server/index.js'), 'utf8'), 'export const v = 2;\n');

    const newer = isHotOverlayNewer('2.8.3', liveDir, computeDepsHash(pkgV1));
    assert.equal(newer?.version, '2.8.4');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('computeDepsHash stays identical when electron-builder strips devDependencies in app.asar', () => {
  const repoPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const packagedAsarPkg = {
    name: repoPkg.name,
    version: repoPkg.version,
    main: repoPkg.main,
    type: repoPkg.type,
    dependencies: repoPkg.dependencies,
  };
  assert.equal(
    computeDepsHash(repoPkg),
    computeDepsHash(packagedAsarPkg),
    'Hot-delta depsHash must match packaged app.asar where devDependencies are stripped'
  );
  // Matches the exact hash already installed in v2.8.4 app.asar so v2.8.4 self-updates with zero UAC
  assert.equal(computeDepsHash(repoPkg), '8997c8838a21a510bbe6e0b9');

  const statsSrc = fs.readFileSync(path.join(ROOT, 'client/src/components/StatsModal.jsx'), 'utf8');
  assert.doesNotMatch(statsSrc, /btn-primary/, 'StatsModal must use btn-accent (never undefined white-on-white btn-primary)');
  assert.match(statsSrc, /handleRescanAllOneClick/, 'StatsModal must expose 1-click Rescan All Songs button');
});
