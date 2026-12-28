import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ARGON_APP_ID,
  ARGON_COMMANDS,
  ARGON_DISPLAY_NAME,
  ARGON_PROTOCOL_VERSION,
  parseArgonCliArgs,
  startArgonBridge,
} from '../server/lib/argon-bridge.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('parseArgonCliArgs parses space-separated, equals-separated, and quoted flags', () => {
  const a = parseArgonCliArgs([
    'LyricStage.exe',
    '--argon-cmd',
    'play_song',
    '--argon-args',
    '{"query":"bohemian"}',
    '--argon-focus',
  ]);
  assert.deepEqual(a, {
    command: 'play_song',
    args: { query: 'bohemian' },
    focus: true,
  });

  const b = parseArgonCliArgs([
    '--argon-cmd=get_status',
    "--argon-args='{}'",
    '--argon-focus=false',
  ]);
  assert.deepEqual(b, {
    command: 'get_status',
    args: {},
    focus: false,
  });

  assert.equal(parseArgonCliArgs(['LyricStage.exe']), null);
});

test('Argon App Bridge binds 127.0.0.1:0, writes manifest atomically, enforces auth, executes commands, and marks running:false on shutdown', async () => {
  const dataDir = makeTempDir('ls-argon-data-');
  const appsDir = makeTempDir('ls-argon-apps-');
  const prevArgonDir = process.env.ARGON_APPS_DIR;
  process.env.ARGON_APPS_DIR = appsDir;

  // Put another app's manifest in the same folder to verify we NEVER overwrite or touch it
  const otherManifestPath = path.join(appsDir, 'other-app.json');
  fs.writeFileSync(otherManifestPath, JSON.stringify({ appId: 'other-app', untouched: true }), 'utf8');

  let focusCalls = 0;
  const broadcastLog = [];
  let rescanRunning = true;
  let cancelCalls = 0;

  const sampleSongs = [
    {
      id: 'song_1',
      title: 'Midnight Echo',
      artist: 'Neon Pulse',
      kind: 'suno',
      durationSec: 195,
      cues: [{ startMs: 1000, endMs: 4000, text: 'Dancing in the midnight echo' }],
      noteCues: [],
    },
    {
      id: 'song_2',
      title: 'Solar Flare',
      artist: 'Aurora',
      kind: 'youtube',
      durationSec: 210,
      cues: [],
      noteCues: [{ startMs: 500, endMs: 2500, notes: ['C4', 'E4', 'G4'] }],
      isInstrumental: true,
    },
  ];

  let bridge;
  try {
    bridge = await startArgonBridge({
      version: '2.8.6',
      dataDir,
      executablePath: 'C:\\Program Files\\LyricStage\\LyricStage.exe',
      focusWindow: () => {
        focusCalls++;
        return true;
      },
      getAppState: () => ({
        songId: 'song_1',
        title: 'Midnight Echo',
        artist: 'Neon Pulse',
        isPlaying: true,
        currentSec: 42.5,
        durationSec: 195,
        activeLine: 'Dancing in the midnight echo',
        volume: 0.85,
        muted: false,
      }),
      broadcastCommand: (cmd) => broadcastLog.push(cmd),
      getSongs: () => sampleSongs,
      getPlaylists: () => [{ id: 'pl_1', name: 'Favorites', songIds: ['song_1', 'song_2'] }],
      searchLyrics: (q) =>
        q.toLowerCase().includes('midnight')
          ? [{ songId: 'song_1', title: 'Midnight Echo', line: 'Dancing in the midnight echo' }]
          : [],
      getRescanStatus: () => ({ running: rescanRunning, processed: 1, total: 5, currentTitle: 'Midnight Echo' }),
      cancelRescan: () => {
        cancelCalls++;
        rescanRunning = false;
        return { running: false };
      },
      getSseClientCount: () => 1,
    });

    // 1. OS-assigned non-zero port on 127.0.0.1
    assert.ok(bridge.port > 0, 'OS should assign a non-zero ephemeral port');
    assert.equal(bridge.baseUrl, `http://127.0.0.1:${bridge.port}`);
    assert.match(bridge.token, /^[0-9a-f]{64}$/i, 'token must be 32-byte hex');

    // 2. Manifest exists, valid JSON, other app manifest untouched
    const manifestPath = path.join(appsDir, `${ARGON_APP_ID}.json`);
    assert.ok(fs.existsSync(manifestPath));
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.protocolVersion, ARGON_PROTOCOL_VERSION);
    assert.equal(manifest.appId, ARGON_APP_ID);
    assert.equal(manifest.displayName, ARGON_DISPLAY_NAME);
    assert.equal(manifest.running, true);
    assert.equal(manifest.pid, process.pid);
    assert.equal(manifest.transport.type, 'http');
    assert.equal(manifest.transport.baseUrl, bridge.baseUrl);
    assert.equal(manifest.transport.token, bridge.token);
    assert.deepEqual(manifest.transport.cliArgs, [
      '--argon-cmd',
      '{command}',
      '--argon-args',
      '{args_json}',
      '--argon-focus',
    ]);
    assert.ok(Array.isArray(manifest.commands) && manifest.commands.length === ARGON_COMMANDS.length);
    const cmdNames = new Set(manifest.commands.map((c) => c.name));
    assert.ok(cmdNames.has('focus_window'));
    assert.ok(cmdNames.has('get_status'));
    assert.ok(cmdNames.has('cancel_task'));
    assert.equal(manifest.commands.find((c) => c.name === 'delete_song')?.risk, 'confirm');
    assert.deepEqual(JSON.parse(fs.readFileSync(otherManifestPath, 'utf8')), {
      appId: 'other-app',
      untouched: true,
    });

    // 3. GET /argon/health (no auth)
    const healthRes = await fetch(`${bridge.baseUrl}/argon/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.protocolVersion, '1.0');
    assert.equal(health.appId, 'lyric-stage');
    assert.equal(health.displayName, 'LyricStage');
    assert.equal(health.version, '2.8.6');
    assert.equal(health.pid, process.pid);

    // 4. Unauthorized 401 checks
    const unauthCmds = await fetch(`${bridge.baseUrl}/argon/commands`);
    assert.equal(unauthCmds.status, 401);
    const unauthExec = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: 'get_status' }),
    });
    assert.equal(unauthExec.status, 401);

    // 5. Authorized GET /argon/commands
    const cmdsRes = await fetch(`${bridge.baseUrl}/argon/commands`, {
      headers: { Authorization: `Bearer ${bridge.token}` },
    });
    assert.equal(cmdsRes.status, 200);
    const cmdsJson = await cmdsRes.json();
    assert.equal(cmdsJson.ok, true);
    assert.equal(cmdsJson.commands.length, ARGON_COMMANDS.length);

    // 6. Authorized POST /argon/execute (get_status + focus: true)
    const statusRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({ command: 'get_status', args: {}, focus: true }),
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.data.nowPlaying.title, 'Midnight Echo');
    assert.equal(statusJson.data.library.songCount, 2);
    assert.equal(focusCalls, 1);

    // 7. Authorized POST /argon/execute (play_song by query)
    const playRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({ command: 'play_song', args: { query: 'solar' }, focus: false }),
    });
    assert.equal(playRes.status, 200);
    const playJson = await playRes.json();
    assert.equal(playJson.ok, true);
    assert.equal(playJson.data.song.id, 'song_2');
    assert.equal(broadcastLog.at(-1)?.command, 'playSong');
    assert.equal(broadcastLog.at(-1)?.songId, 'song_2');

    // 8. Authorized POST /argon/execute (cancel_task)
    const cancelRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({ command: 'cancel_task', args: {} }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = await cancelRes.json();
    assert.equal(cancelJson.ok, true);
    assert.equal(cancelCalls, 1);
    assert.deepEqual(cancelJson.data.cancelled, ['library_rescan']);

    // 8.5 Authorized POST /argon/execute (set_panel open/close settings, set_display_mode, set_audio_dsp, set_playback_modes)
    const panelRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({ command: 'set_panel', args: { panel: 'settings', action: 'open' }, focus: true }),
    });
    assert.equal(panelRes.status, 200);
    assert.equal(broadcastLog.at(-1)?.command, 'setPanel');
    assert.equal(broadcastLog.at(-1)?.panel, 'settings');
    assert.equal(broadcastLog.at(-1)?.action, 'open');

    const modeRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({
        command: 'set_display_mode',
        args: { stageMode: 'both', notesView: 'staff', instrument: 'piano' },
      }),
    });
    assert.equal(modeRes.status, 200);
    assert.equal(broadcastLog.at(-1)?.command, 'setDisplayMode');
    assert.equal(broadcastLog.at(-1)?.stageMode, 'both');
    assert.equal(broadcastLog.at(-1)?.instrument, 'piano');

    const dspRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({
        command: 'set_audio_dsp',
        args: { eqPreset: 'vocal', reverbMix: 30, loudnessNorm: true },
      }),
    });
    assert.equal(dspRes.status, 200);
    assert.equal(broadcastLog.at(-1)?.command, 'setAudioDsp');
    assert.equal(broadcastLog.at(-1)?.eqPreset, 'vocal');

    assert.ok(ARGON_COMMANDS.length >= 65, 'Total Control v2.0 should expose 65+ commands');
    assert.equal(manifest.commands.find((c) => c.name === 'delete_playlist')?.risk, 'confirm');
    assert.equal(manifest.commands.find((c) => c.name === 'update_song_lyrics')?.risk, 'confirm');

    // 8.6 Total Control v2.0 commands: queue, EQ, tempo/pitch, ab loop, modal, layout, navigate_to_lyric_line, song details, musical notes
    const qRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ command: 'get_queue', args: {} }),
    });
    assert.equal(qRes.status, 200);
    assert.equal((await qRes.json()).ok, true);

    const eqRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ command: 'set_equalizer', args: { preset: 'bass', gains: [4, 2, 0, 1, 2] } }),
    });
    assert.equal(eqRes.status, 200);
    assert.deepEqual(broadcastLog.at(-1)?.eqGains, [4, 2, 0, 1, 2]);

    const navRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ command: 'navigate_to_lyric_line', args: { phrase: 'midnight echo' } }),
    });
    assert.equal(navRes.status, 200);
    const navJson = await navRes.json();
    assert.equal(navJson.data.lineIndex, 0);
    assert.equal(broadcastLog.at(-1)?.command, 'seek');

    const modalRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ command: 'open_modal', args: { modal: 'audio_studio' } }),
    });
    assert.equal(modalRes.status, 200);
    assert.equal(broadcastLog.at(-1)?.panel, 'audio_studio');

    const studioStateRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ command: 'get_audio_studio_state', args: {} }),
    });
    assert.equal(studioStateRes.status, 200);
    assert.equal((await studioStateRes.json()).ok, true);

    const notesRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ command: 'get_musical_notes', args: { songId: 'song_2' } }),
    });
    assert.equal(notesRes.status, 200);
    assert.equal((await notesRes.json()).data.noteCues.length, 1);

    // 9. Validation error -> 400
    const badRes = await fetch(`${bridge.baseUrl}/argon/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.token}`,
      },
      body: JSON.stringify({ command: 'playback_control', args: { action: 'explode' } }),
    });
    assert.equal(badRes.status, 400);
    const badJson = await badRes.json();
    assert.equal(badJson.ok, false);

    // 10. Graceful shutdown sets running: false while preserving executablePath & commands
    await bridge.shutdown();
    const afterShutdown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(afterShutdown.running, false);
    assert.equal(afterShutdown.executablePath, 'C:\\Program Files\\LyricStage\\LyricStage.exe');
    assert.equal(afterShutdown.commands.length, ARGON_COMMANDS.length);
    assert.deepEqual(afterShutdown.transport.cliArgs, [
      '--argon-cmd',
      '{command}',
      '--argon-args',
      '{args_json}',
      '--argon-focus',
    ]);
  } finally {
    if (bridge) await bridge.shutdown().catch(() => {});
    if (prevArgonDir === undefined) delete process.env.ARGON_APPS_DIR;
    else process.env.ARGON_APPS_DIR = prevArgonDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(appsDir, { recursive: true, force: true });
  }
});
