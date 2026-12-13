#!/usr/bin/env node
/**
 * Syncs all shared feature upgrades from the primary LyricStage repo into the
 * credential-free public Users repo (../lyricstageusers) without overwriting
 * users-edition identity, directory-api auth, or app IDs.
 *
 * Usage: node scripts/sync-to-users.mjs [targetDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.resolve(process.argv[2] || path.join(ROOT, '..', 'lyricstageusers'));

if (!fs.existsSync(path.join(TARGET, 'package.json'))) {
  console.error(`Target repo not found: ${TARGET}`);
  process.exit(1);
}

const DIRECT_COPY = [
  'client/src/App.jsx',
  'client/src/styles.css',
  'client/src/components/AddSongModal.jsx',
  'client/src/components/AudioStudioDrawer.jsx',
  'client/src/components/CommandPalette.jsx',
  'client/src/components/EditSongModal.jsx',
  'client/src/components/InsightsModal.jsx',
  'client/src/components/KaraokeLine.jsx',
  'client/src/components/KaraokeStage.jsx',
  'client/src/components/LibrarySidebar.jsx',
  'client/src/components/MoodPopover.jsx',
  'client/src/components/MoodStageCanvas.jsx',
  'client/src/components/PlayerDock.jsx',
  'client/src/components/PosterModal.jsx',
  'client/src/components/QueuePanel.jsx',
  'client/src/components/RecordStudioModal.jsx',
  'client/src/components/StatsModal.jsx',
  'client/src/components/TvCastModal.jsx',
  'client/src/components/TvCastStage.jsx',
  'client/src/components/VideoExportModal.jsx',
  'client/src/components/VisualizerCanvas.jsx',
  'client/src/lib/audio-cadence.js',
  'client/src/lib/audio-engine.js',
  'client/src/lib/color-extract.js',
  'client/src/lib/karaoke.js',
  'client/src/lib/poster-export.js',
  'client/src/lib/qr-svg.js',
  'client/src/lib/recorder.js',
  'server/lib/gemini-service.js',
  'server/lib/library-store.js',
  'server/lib/update-downloader.js',
  'server/lib/vendor/subtitle-parser.cjs',
  'server/lib/vocal-cadence.js',
  'server/lib/word-aligner.js',
  'server/lib/youtube-extractor.js',
  'desktop/main.cjs',
  'desktop/preload.cjs',
  'extension/background.js',
  'extension/content.js',
  'extension/content.css',
  'extension/popup.html',
  'extension/popup.css',
  'extension/popup.js',
  'mobile/lib/models/song.dart',
  'mobile/lib/screens/add_song_sheet.dart',
  'mobile/lib/screens/edit_song_screen.dart',
  'mobile/lib/services/gemini_client.dart',
  'mobile/lib/services/karaoke_schedule.dart',
  'mobile/lib/services/media_importer.dart',
  'mobile/android/app/src/main/res/xml/file_paths.xml',
  'tests/karaoke-timing.test.js',
  'tests/v26-upgrades.test.js',
  'mobile/test/karaoke_timing_test.dart',
  'mobile/test/v26_upgrades_test.dart',
];

let copied = 0;
for (const rel of DIRECT_COPY) {
  const src = path.join(ROOT, rel);
  const dst = path.join(TARGET, rel);
  if (!fs.existsSync(src)) continue;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++;
}

// Sync extension/manifest.json while preserving target's own version
{
  const srcManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8'));
  const dstPath = path.join(TARGET, 'extension/manifest.json');
  const dstManifest = JSON.parse(fs.readFileSync(dstPath, 'utf8'));
  srcManifest.version = dstManifest.version;
  fs.writeFileSync(dstPath, JSON.stringify(srcManifest, null, 2) + '\n', 'utf8');
  copied++;
}

// Sync mobile/lib/services/player_controller.dart with users-edition Drive-only check
{
  let src = fs.readFileSync(path.join(ROOT, 'mobile/lib/services/player_controller.dart'), 'utf8');
  src = src
    .replace(
      'if (file == null && sync != null && (sync!.isCloudDbConfigured || sync!.isDriveBackupConfigured)) {',
      'if (file == null && sync != null && sync!.isDriveBackupConfigured) {'
    )
    .replace(
      "statusNotice = 'Fetching MP3 from Cloud DB…';",
      "statusNotice = 'Fetching MP3 from Google Drive…';"
    );
  fs.writeFileSync(path.join(TARGET, 'mobile/lib/services/player_controller.dart'), src, 'utf8');
  copied++;
}

// Sync mobile/lib/screens/home_screen.dart without single-user Cloud DB badge
{
  let src = fs.readFileSync(path.join(ROOT, 'mobile/lib/screens/home_screen.dart'), 'utf8');
  src = src
    .replace(
      /s\.isCloudDbConfigured\s*\?\s*Icons\.storage_rounded\s*:\s*s\.isCloudConfigured \|\| s\.isDriveBackupConfigured/m,
      's.isCloudConfigured || s.isDriveBackupConfigured'
    )
    .replace(
      /\(s\.isCloudDbConfigured\s*\?\s*'Cloud DB'\s*:\s*s\.isDriveBackupConfigured/m,
      '(s.isDriveBackupConfigured'
    );
  fs.writeFileSync(path.join(TARGET, 'mobile/lib/screens/home_screen.dart'), src, 'utf8');
  copied++;
}

// Sync Android background playback & native resumable updater files (rewriting package/channel/repo IDs)
{
  let ms = fs.readFileSync(path.join(ROOT, 'mobile/lib/services/media_session.dart'), 'utf8');
  ms = ms.replaceAll('dev.dali951.lyricstage.audio', 'app.lyricstage.users.audio');
  fs.writeFileSync(path.join(TARGET, 'mobile/lib/services/media_session.dart'), ms, 'utf8');
  copied++;

  let pmb = fs.readFileSync(path.join(ROOT, 'mobile/lib/services/phone_media_bridge.dart'), 'utf8');
  pmb = pmb.replaceAll('dev.dali951.lyricstage/media_store', 'app.lyricstage.users/media_store');
  fs.writeFileSync(path.join(TARGET, 'mobile/lib/services/phone_media_bridge.dart'), pmb, 'utf8');
  copied++;

  const targetUpdPath = path.join(TARGET, 'mobile/lib/services/updater_service.dart');
  const existingUsersUpd = fs.readFileSync(targetUpdPath, 'utf8');
  const verMatch = /defaultValue:\s*'([^']+)'/.exec(existingUsersUpd);
  const usersVer = verMatch ? verMatch[1] : '1.1.1';
  let upd = fs.readFileSync(path.join(ROOT, 'mobile/lib/services/updater_service.dart'), 'utf8');
  upd = upd
    .replace("static const String githubRepo = 'DALI951/lyricstage';", "static const String githubRepo = 'DALI951/lyricstageusers';")
    .replace(/defaultValue:\s*'[^']+'/, `defaultValue: '${usersVer}'`);
  fs.writeFileSync(targetUpdPath, upd, 'utf8');
  copied++;

  for (const ktName of ['UpdateDownloadService.kt', 'UpdateInstallReceiver.kt']) {
    let kt = fs.readFileSync(
      path.join(ROOT, 'mobile/android/app/src/main/kotlin/dev/dali951/lyricstage_mobile', ktName),
      'utf8'
    );
    kt = kt.replace('package dev.dali951.lyricstage_mobile', 'package app.lyricstage.users');
    fs.writeFileSync(
      path.join(TARGET, 'mobile/android/app/src/main/kotlin/app/lyricstage/users', ktName),
      kt,
      'utf8'
    );
    copied++;
  }
}

console.log(`Synced ${copied} shared feature files into ${TARGET}`);
