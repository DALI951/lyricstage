<?php
declare(strict_types=1);

/**
 * LyricStage Cloud Sync & MP3 Storage API (PHP 8 + MySQL PDO)
 *
 * Deployed to /public_html/lyricstage/api.php on private hosting.
 * Shares the MySQL database safely using `ls_` table prefixes:
 *   - ls_songs       (canonical songs + JSON lyrics/cues/tracks/mood/insights)
 *   - ls_playlists   (playlists + ordered song IDs)
 *   - ls_tombstones  (180-day TTL deleted songs & playlists)
 *   - ls_media       (index of stored MP3/M4A/WAV audio & cover art files)
 *   - ls_meta        (encrypted key vault envelope & schema version)
 *
 * Binary audio/cover files live in ./storage/<songId>/ blocked by .htaccess
 * and are served ONLY via authenticated `action=download_media` with HTTP Range (206).
 */

const LS_CLOUD_VERSION = '2.8.5';
const LS_TIMING_RANK = [
    'ai-word'         => 6,
    'manual'          => 5,
    'yt-karaoke'      => 5,
    'id3-synced'      => 5,
    'lrclib'          => 4,
    'netease'         => 4,
    'yt-cc'           => 4,
    'ai-hybrid'       => 4,
    'ai-line'         => 4,
    'ai-instrumental' => 4,
    'yt-asr'          => 3,
    'ai-youtube'      => 3,
    'bpm'             => 1,
    'none'            => 0,
];

const LS_AUDIO_MIME = [
    '.mp3'  => 'audio/mpeg',
    '.m4a'  => 'audio/mp4',
    '.mp4'  => 'audio/mp4',
    '.wav'  => 'audio/wav',
    '.flac' => 'audio/flac',
    '.ogg'  => 'audio/ogg',
    '.opus' => 'audio/ogg',
    '.webm' => 'audio/webm',
    '.aac'  => 'audio/aac',
];

const LS_COVER_MIME = [
    '.jpg'  => 'image/jpeg',
    '.jpeg' => 'image/jpeg',
    '.png'  => 'image/png',
    '.webp' => 'image/webp',
];

// CORS for local PC browser / extension diagnostics (all non-health calls require secret token)
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Authorization, Content-Type, X-LyricStage-Token, Range');
header('Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges, ETag');
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function ls_json(int $status, array $payload): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function ls_cfg(): array
{
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $path = __DIR__ . '/config.php';
    if (!is_file($path)) {
        ls_json(500, ['ok' => false, 'error' => 'Server config.php is missing.']);
    }
    $cfg = require $path;
    return $cfg;
}

function ls_storage_root(): string
{
    $dir = __DIR__ . '/storage';
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    $ht = $dir . '/.htaccess';
    if (!is_file($ht)) {
        @file_put_contents($ht, "Options -Indexes\n<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
    }
    return $dir;
}

function ls_require_auth(): void
{
    $cfg = ls_cfg();
    $expectedHash = strtolower(trim((string)($cfg['tokenHash'] ?? '')));
    if (strlen($expectedHash) !== 64 || !ctype_xdigit($expectedHash)) {
        ls_json(500, ['ok' => false, 'error' => 'Invalid server tokenHash configuration.']);
    }

    $raw = '';
    if (!empty($_SERVER['HTTP_X_LYRICSTAGE_TOKEN'])) {
        $raw = trim((string)$_SERVER['HTTP_X_LYRICSTAGE_TOKEN']);
    } else {
        $auth = (string)($_SERVER['HTTP_AUTHORIZATION']
            ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
            ?? '');
        if ($auth === '' && function_exists('apache_request_headers')) {
            $hdrs = apache_request_headers();
            foreach ($hdrs as $k => $v) {
                if (strcasecmp($k, 'Authorization') === 0) {
                    $auth = (string)$v;
                    break;
                }
                if (strcasecmp($k, 'X-LyricStage-Token') === 0) {
                    $raw = trim((string)$v);
                    break;
                }
            }
        }
        if ($raw === '' && preg_match('/^Bearer\s+(.+)$/i', trim($auth), $m)) {
            $raw = trim($m[1]);
        }
    }

    if ($raw === '' || strlen($raw) < 16) {
        ls_json(401, ['ok' => false, 'error' => 'Missing or invalid LyricStage API token.']);
    }
    $gotHash = hash('sha256', $raw);
    if (!hash_equals($expectedHash, $gotHash)) {
        ls_json(401, ['ok' => false, 'error' => 'Unauthorized API token.']);
    }
}

function ls_db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    $db = ls_cfg()['db'];
    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=%s',
        $db['host'] ?? 'localhost',
        $db['name'],
        $db['charset'] ?? 'utf8mb4'
    );
    $pdo = new PDO($dsn, $db['user'], $db['pass'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
    ls_ensure_schema($pdo);
    return $pdo;
}

function ls_ensure_schema(PDO $pdo): void
{
    static $done = false;
    if ($done) return;
    $done = true;

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS ls_songs (
            id           VARCHAR(80)  NOT NULL PRIMARY KEY,
            source       VARCHAR(32)  NOT NULL DEFAULT 'local',
            external_id  VARCHAR(128) NOT NULL DEFAULT '',
            title        VARCHAR(512) NOT NULL DEFAULT '',
            artist       VARCHAR(255) NOT NULL DEFAULT '',
            timing_source VARCHAR(32) NOT NULL DEFAULT 'none',
            favorite     TINYINT(1)   NOT NULL DEFAULT 0,
            play_count   INT          NOT NULL DEFAULT 0,
            created_at   BIGINT       NOT NULL DEFAULT 0,
            updated_at   BIGINT       NOT NULL DEFAULT 0,
            payload_json LONGTEXT     NOT NULL,
            INDEX idx_ls_songs_ext (source, external_id),
            INDEX idx_ls_songs_upd (updated_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS ls_playlists (
            id           VARCHAR(80)  NOT NULL PRIMARY KEY,
            name         VARCHAR(255) NOT NULL DEFAULT '',
            created_at   BIGINT       NOT NULL DEFAULT 0,
            updated_at   BIGINT       NOT NULL DEFAULT 0,
            payload_json MEDIUMTEXT   NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS ls_tombstones (
            kind       ENUM('song','playlist') NOT NULL,
            item_id    VARCHAR(80) NOT NULL,
            deleted_at BIGINT      NOT NULL DEFAULT 0,
            PRIMARY KEY (kind, item_id),
            INDEX idx_ls_tomb_ts (deleted_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS ls_media (
            song_id    VARCHAR(80) NOT NULL,
            kind       ENUM('audio','cover') NOT NULL,
            file_name  VARCHAR(64) NOT NULL,
            ext        VARCHAR(16) NOT NULL,
            mime_type  VARCHAR(64) NOT NULL,
            size_bytes BIGINT      NOT NULL DEFAULT 0,
            sha256     CHAR(64)    NOT NULL DEFAULT '',
            updated_at BIGINT      NOT NULL DEFAULT 0,
            PRIMARY KEY (song_id, kind)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS ls_meta (
            meta_key   VARCHAR(64) NOT NULL PRIMARY KEY,
            meta_value LONGTEXT    NOT NULL,
            updated_at BIGINT      NOT NULL DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
}

function ls_now_ms(): int
{
    return (int)round(microtime(true) * 1000);
}

function ls_to_epoch_ms(mixed $val): int
{
    if (is_int($val)) return $val > 0 ? $val : 0;
    if (is_float($val)) return is_finite($val) && $val > 0 ? (int)round($val) : 0;
    if (is_string($val) && trim($val) !== '') {
        if (is_numeric($val)) {
            $n = (float)$val;
            return $n > 0 ? (int)round($n) : 0;
        }
        $t = strtotime($val);
        return $t !== false && $t > 0 ? $t * 1000 : 0;
    }
    return 0;
}

function ls_safe_id(string $raw): string
{
    $clean = preg_replace('/[^a-zA-Z0-9_-]/', '', $raw) ?? '';
    if (strlen($clean) < 2 || strlen($clean) > 80) {
        return '';
    }
    return $clean;
}

function ls_normalize_ext(string $raw, string $kind): string
{
    $ext = strtolower(trim($raw));
    if ($ext !== '' && $ext[0] !== '.') $ext = '.' . $ext;
    if ($kind === 'audio') {
        return isset(LS_AUDIO_MIME[$ext]) ? $ext : '.mp3';
    }
    return isset(LS_COVER_MIME[$ext]) ? $ext : '.jpg';
}

function ls_is_valid_audio_head(string $head): bool
{
    if (strlen($head) < 12) return false;
    $b = array_values(unpack('C*', substr($head, 0, 12)));
    // MP4 / M4A (....ftyp)
    if ($b[4] === 0x66 && $b[5] === 0x74 && $b[6] === 0x79 && $b[7] === 0x70) return true;
    // MP3 ID3
    if ($b[0] === 0x49 && $b[1] === 0x44 && $b[2] === 0x33) return true;
    // MPEG frame sync
    if ($b[0] === 0xff && ($b[1] & 0xe0) === 0xe0 && ($b[1] & 0x06) !== 0) return true;
    // ADTS AAC
    if ($b[0] === 0xff && ($b[1] & 0xf6) === 0xf0) return true;
    // OggS
    if ($b[0] === 0x4f && $b[1] === 0x67 && $b[2] === 0x67 && $b[3] === 0x53) return true;
    // RIFF WAVE
    if ($b[0] === 0x52 && $b[1] === 0x49 && $b[2] === 0x46 && $b[3] === 0x46 && $b[8] === 0x57 && $b[9] === 0x41) return true;
    // FLAC
    if ($b[0] === 0x66 && $b[1] === 0x4c && $b[2] === 0x61 && $b[3] === 0x43) return true;
    // WebM / Matroska EBML
    if ($b[0] === 0x1a && $b[1] === 0x45 && $b[2] === 0xdf && $b[3] === 0xa3) return true;
    return false;
}

function ls_is_valid_image_head(string $head): bool
{
    if (strlen($head) < 12) return false;
    $b = array_values(unpack('C*', substr($head, 0, 12)));
    // JPEG
    if ($b[0] === 0xff && $b[1] === 0xd8 && $b[2] === 0xff) return true;
    // PNG
    if ($b[0] === 0x89 && $b[1] === 0x50 && $b[2] === 0x4e && $b[3] === 0x47) return true;
    // WEBP (RIFF....WEBP)
    if ($b[0] === 0x52 && $b[1] === 0x49 && $b[2] === 0x46 && $b[3] === 0x46 && $b[8] === 0x57 && $b[9] === 0x45) return true;
    // GIF
    if ($b[0] === 0x47 && $b[1] === 0x49 && $b[2] === 0x46) return true;
    return false;
}

function ls_rrmdir(string $dir): void
{
    if (!is_dir($dir)) return;
    $items = @scandir($dir);
    if ($items === false) return;
    foreach ($items as $it) {
        if ($it === '.' || $it === '..') continue;
        $p = $dir . '/' . $it;
        if (is_dir($p)) {
            ls_rrmdir($p);
        } else {
            @unlink($p);
        }
    }
    @rmdir($dir);
}

function ls_delete_song_media(PDO $pdo, string $songId): void
{
    $safe = ls_safe_id($songId);
    if ($safe === '') return;
    $pdo->prepare('DELETE FROM ls_media WHERE song_id = ?')->execute([$safe]);
    $dir = ls_storage_root() . '/' . $safe;
    if (is_dir($dir)) {
        ls_rrmdir($dir);
    }
}

function ls_strip_local_fields(array $song): array
{
    unset(
        $song['audioFile'],
        $song['audioUrl'],
        $song['coverFile'],
        $song['coverUrl'],
        $song['avatarFile'],
        $song['avatarUrl']
    );
    $song['updatedAt'] = ls_to_epoch_ms($song['updatedAt'] ?? $song['createdAt'] ?? ls_now_ms());
    $song['createdAt'] = ls_to_epoch_ms($song['createdAt'] ?? $song['updatedAt']);
    return $song;
}

function ls_merge_track_maps(mixed $primary, mixed $secondary): array
{
    $p = is_array($primary) ? $primary : [];
    $s = is_array($secondary) ? $secondary : [];
    $keys = array_unique(array_merge(array_keys($s), array_keys($p)));
    $out = [];
    foreach ($keys as $k) {
        $a = isset($p[$k]) && is_array($p[$k]) ? $p[$k] : [];
        $b = isset($s[$k]) && is_array($s[$k]) ? $s[$k] : [];
        if ($a && $b) {
            $comb = [];
            foreach ($b as $cid => $txt) {
                $t = trim((string)$txt);
                if ($t !== '') $comb[(string)$cid] = $t;
            }
            foreach ($a as $cid => $txt) {
                $t = trim((string)$txt);
                if ($t !== '') $comb[(string)$cid] = $t;
            }
            $out[$k] = $comb;
        } elseif ($a) {
            $out[$k] = $a;
        } elseif ($b) {
            $out[$k] = $b;
        }
    }
    return $out;
}

function ls_merge_two_songs(array $local, array $incoming): array
{
    $localUpd = ls_to_epoch_ms($local['updatedAt'] ?? 0);
    $incUpd   = ls_to_epoch_ms($incoming['updatedAt'] ?? 0);
    $remoteWins = $incUpd > $localUpd;
    $winner = $remoteWins ? $incoming : $local;
    $loser  = $remoteWins ? $local : $incoming;

    $wTiming = (string)($winner['timingSource'] ?? 'none');
    $lTiming = (string)($loser['timingSource'] ?? 'none');
    $wRank = LS_TIMING_RANK[$wTiming] ?? 0;
    $lRank = LS_TIMING_RANK[$lTiming] ?? 0;
    $wCues = isset($winner['cues']) && is_array($winner['cues']) ? $winner['cues'] : [];
    $lCues = isset($loser['cues']) && is_array($loser['cues']) ? $loser['cues'] : [];
    $keepLoserCues = $lRank > $wRank && count($lCues) > 0 && ($wRank <= 1 || count($wCues) === 0);

    $merged = array_merge($loser, $winner);
    $merged['id'] = (string)$local['id'];
    foreach (['sourceUrl', 'externalId', 'youtubeId', 'remoteAudioUrl', 'remoteCoverUrl', 'artist', 'styleTags', 'audioSource'] as $f) {
        if (empty($winner[$f]) && !empty($loser[$f])) {
            $merged[$f] = $loser[$f];
        }
    }
    if (empty($winner['displayTags']) && !empty($loser['displayTags'])) {
        $merged['displayTags'] = $loser['displayTags'];
    }
    $merged['durationSec'] = ((float)($winner['durationSec'] ?? 0)) > 0
        ? (float)$winner['durationSec']
        : (float)($loser['durationSec'] ?? 0);
    if (($winner['bpm'] ?? null) === null && ($loser['bpm'] ?? null) !== null) {
        $merged['bpm'] = $loser['bpm'];
    }
    if ($keepLoserCues) {
        $merged['rawLyrics'] = !empty($loser['rawLyrics']) ? $loser['rawLyrics'] : ($winner['rawLyrics'] ?? '');
        $merged['cues'] = $lCues;
        $merged['timingSource'] = $lTiming;
        $merged['lyricsEngineVersion'] = $loser['lyricsEngineVersion'] ?? '';
        $merged['lyricsOrigin'] = $loser['lyricsOrigin'] ?? '';
        $merged['lyricsUpdatedAt'] = $loser['lyricsUpdatedAt'] ?? null;
        $merged['syncConfidence'] = $loser['syncConfidence'] ?? null;
        $merged['syncModel'] = $loser['syncModel'] ?? '';
        $merged['tracks'] = ls_merge_track_maps($loser['tracks'] ?? [], $winner['tracks'] ?? []);
    } else {
        $merged['rawLyrics'] = !empty($winner['rawLyrics']) ? $winner['rawLyrics'] : ($loser['rawLyrics'] ?? '');
        $merged['cues'] = count($wCues) > 0 ? $wCues : $lCues;
        if (empty($winner['lyricsEngineVersion']) && !empty($loser['lyricsEngineVersion'])) {
            $merged['lyricsEngineVersion'] = $loser['lyricsEngineVersion'];
        }
        if (empty($winner['lyricsOrigin']) && !empty($loser['lyricsOrigin'])) {
            $merged['lyricsOrigin'] = $loser['lyricsOrigin'];
        }
        if (empty($winner['lyricsUpdatedAt']) && !empty($loser['lyricsUpdatedAt'])) {
            $merged['lyricsUpdatedAt'] = $loser['lyricsUpdatedAt'];
        }
        $merged['tracks'] = ls_merge_track_maps($winner['tracks'] ?? [], $loser['tracks'] ?? []);
    }
    // Preserve AI-generated synced musical notes across merges
    $wNotes = isset($winner['noteCues']) && is_array($winner['noteCues']) ? $winner['noteCues'] : [];
    $lNotes = isset($loser['noteCues']) && is_array($loser['noteCues']) ? $loser['noteCues'] : [];
    $wNotesTs = ls_to_epoch_ms($winner['notesUpdatedAt'] ?? 0);
    $lNotesTs = ls_to_epoch_ms($loser['notesUpdatedAt'] ?? 0);
    $keepLoserNotes = count($lNotes) > 0 && (count($wNotes) === 0 || $lNotesTs > $wNotesTs);
    $merged['noteCues'] = $keepLoserNotes ? $lNotes : (count($wNotes) > 0 ? $wNotes : $lNotes);
    $merged['musicalKey'] = (string)(($keepLoserNotes ? ($loser['musicalKey'] ?? '') : ($winner['musicalKey'] ?? '')) ?: ($loser['musicalKey'] ?? $winner['musicalKey'] ?? ''));
    $merged['isInstrumental'] = count($merged['cues'] ?? []) === 0 && (!empty($winner['isInstrumental']) || !empty($loser['isInstrumental']));
    $merged['notesModel'] = (string)(($keepLoserNotes ? ($loser['notesModel'] ?? '') : ($winner['notesModel'] ?? '')) ?: ($loser['notesModel'] ?? $winner['notesModel'] ?? ''));
    $notesTsMax = max($wNotesTs, $lNotesTs);
    if ($notesTsMax > 0) $merged['notesUpdatedAt'] = $notesTsMax;

    $wLang = (string)($winner['sourceLanguage'] ?? 'auto');
    $lLang = (string)($loser['sourceLanguage'] ?? 'auto');
    $merged['sourceLanguage'] = ($wLang !== '' && $wLang !== 'auto') ? $wLang : ($lLang !== '' ? $lLang : 'auto');
    if (empty($winner['mood']) && !empty($loser['mood'])) {
        $merged['mood'] = $loser['mood'];
    }
    if (empty($winner['insights']) && !empty($loser['insights'])) {
        $merged['insights'] = $loser['insights'];
    }
    $merged['needsLanAudioTransfer'] = !empty($winner['needsLanAudioTransfer']) || !empty($loser['needsLanAudioTransfer']);
    $merged['playCount'] = max((int)($local['playCount'] ?? 0), (int)($incoming['playCount'] ?? 0));
    $lp = max(ls_to_epoch_ms($local['lastPlayedAt'] ?? 0), ls_to_epoch_ms($incoming['lastPlayedAt'] ?? 0));
    $merged['lastPlayedAt'] = $lp > 0 ? $lp : null;
    $cA = ls_to_epoch_ms($local['createdAt'] ?? 0);
    $cB = ls_to_epoch_ms($incoming['createdAt'] ?? 0);
    $merged['createdAt'] = ($cA > 0 && $cB > 0) ? min($cA, $cB) : max($cA, $cB);
    $merged['updatedAt'] = max($localUpd, $incUpd);

    return ls_strip_local_fields($merged);
}

function ls_ext_key(array $song): string
{
    $src = (string)($song['source'] ?? '');
    $k = trim((string)($song['externalId'] ?? ''));
    if ($k === '') $k = trim((string)($song['youtubeId'] ?? ''));
    if (($src === 'youtube' || $src === 'suno') && $k !== '') {
        return $src . ':' . strtolower($k);
    }
    return '';
}

function ls_build_media_inventory(PDO $pdo): array
{
    $root = ls_storage_root();
    $rows = $pdo->query('SELECT * FROM ls_media')->fetchAll();
    $inv = [];
    foreach ($rows as $r) {
        $sid = $r['song_id'];
        $kind = $r['kind'];
        $path = $root . '/' . $sid . '/' . $r['file_name'];
        if (!is_file($path) || filesize($path) <= 0) {
            continue;
        }
        $sz = (int)filesize($path);
        if (!isset($inv[$sid])) {
            $inv[$sid] = [
                'hasAudio' => false,
                'audioExt' => '',
                'audioSizeBytes' => 0,
                'audioMime' => '',
                'audioSha256' => '',
                'hasCover' => false,
                'coverExt' => '',
                'coverSizeBytes' => 0,
            ];
        }
        if ($kind === 'audio') {
            $inv[$sid]['hasAudio'] = true;
            $inv[$sid]['audioExt'] = $r['ext'];
            $inv[$sid]['audioSizeBytes'] = $sz;
            $inv[$sid]['audioMime'] = $r['mime_type'];
            $inv[$sid]['audioSha256'] = $r['sha256'];
        } elseif ($kind === 'cover') {
            $inv[$sid]['hasCover'] = true;
            $inv[$sid]['coverExt'] = $r['ext'];
            $inv[$sid]['coverSizeBytes'] = $sz;
        }
    }
    return $inv;
}

function ls_store_validated_media(PDO $pdo, string $songId, string $kind, string $ext, string $tmpFile): array
{
    $cfg = ls_cfg();
    $maxBytes = $kind === 'audio'
        ? (int)($cfg['maxAudioBytes'] ?? 80 * 1024 * 1024)
        : (int)($cfg['maxCoverBytes'] ?? 12 * 1024 * 1024);

    if (!is_file($tmpFile)) {
        ls_json(400, ['ok' => false, 'error' => 'Temporary upload file missing.']);
    }
    $size = (int)filesize($tmpFile);
    $minSize = $kind === 'audio' ? 1024 : 128;
    if ($size < $minSize) {
        @unlink($tmpFile);
        ls_json(400, ['ok' => false, 'error' => 'Uploaded file is too small or empty.']);
    }
    if ($size > $maxBytes) {
        @unlink($tmpFile);
        ls_json(413, ['ok' => false, 'error' => "File exceeds maximum allowed size ({$maxBytes} bytes)."]);
    }

    $fh = fopen($tmpFile, 'rb');
    $head = $fh ? (string)fread($fh, 16) : '';
    if ($fh) fclose($fh);

    if ($kind === 'audio' && !ls_is_valid_audio_head($head)) {
        @unlink($tmpFile);
        ls_json(400, ['ok' => false, 'error' => 'Uploaded file is not a valid unencrypted audio file.']);
    }
    if ($kind === 'cover' && !ls_is_valid_image_head($head)) {
        @unlink($tmpFile);
        ls_json(400, ['ok' => false, 'error' => 'Uploaded file is not a valid image file.']);
    }

    $cleanExt = ls_normalize_ext($ext, $kind);
    $mime = $kind === 'audio'
        ? (LS_AUDIO_MIME[$cleanExt] ?? 'audio/mpeg')
        : (LS_COVER_MIME[$cleanExt] ?? 'image/jpeg');

    $songDir = ls_storage_root() . '/' . $songId;
    if (!is_dir($songDir) && !@mkdir($songDir, 0750, true)) {
        @unlink($tmpFile);
        ls_json(500, ['ok' => false, 'error' => 'Could not create storage directory.']);
    }

    $fileName = $kind . $cleanExt;
    $dest = $songDir . '/' . $fileName;

    // Remove older variants with different extension (e.g. upgrading audio.m4a -> audio.mp3)
    foreach (@scandir($songDir) ?: [] as $f) {
        if ($f !== $fileName && preg_match('/^' . preg_quote($kind, '/') . '\.[a-z0-9]+$/i', $f)) {
            @unlink($songDir . '/' . $f);
        }
    }

    if (!@rename($tmpFile, $dest)) {
        if (!@copy($tmpFile, $dest)) {
            @unlink($tmpFile);
            ls_json(500, ['ok' => false, 'error' => 'Could not move uploaded file into storage.']);
        }
        @unlink($tmpFile);
    }

    $sha = hash_file('sha256', $dest) ?: '';
    $now = ls_now_ms();
    $st = $pdo->prepare("
        INSERT INTO ls_media (song_id, kind, file_name, ext, mime_type, size_bytes, sha256, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            file_name = VALUES(file_name),
            ext = VALUES(ext),
            mime_type = VALUES(mime_type),
            size_bytes = VALUES(size_bytes),
            sha256 = VALUES(sha256),
            updated_at = VALUES(updated_at)
    ");
    $st->execute([$songId, $kind, $fileName, $cleanExt, $mime, $size, $sha, $now]);

    return [
        'ok' => true,
        'songId' => $songId,
        'kind' => $kind,
        'fileName' => $fileName,
        'ext' => $cleanExt,
        'mimeType' => $mime,
        'sizeBytes' => $size,
        'sha256' => $sha,
        'updatedAt' => $now,
    ];
}

function ls_cleanup_stale_tmp(): void
{
    $tmpRoot = ls_storage_root() . '/_tmp';
    if (!is_dir($tmpRoot)) return;
    $cutoff = time() - 7200;
    foreach (@scandir($tmpRoot) ?: [] as $d) {
        if ($d === '.' || $d === '..') continue;
        $p = $tmpRoot . '/' . $d;
        if (is_dir($p) && (@filemtime($p) ?: time()) < $cutoff) {
            ls_rrmdir($p);
        }
    }
}

// ---------------------------------------------------------------------------
// Account Auth & Encrypted Connection Bundle (Zero-Firebase Google OAuth + Email/Password)
// ---------------------------------------------------------------------------

function ls_meta_get(PDO $pdo, string $key): ?string
{
    $st = $pdo->prepare('SELECT meta_value FROM ls_meta WHERE meta_key = ?');
    $st->execute([$key]);
    $row = $st->fetch();
    return $row ? (string)$row['meta_value'] : null;
}

function ls_meta_set(PDO $pdo, string $key, string $val): void
{
    $now = ls_now_ms();
    $st = $pdo->prepare("
        INSERT INTO ls_meta (meta_key, meta_value, updated_at)
        VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)
    ");
    $st->execute([$key, $val, $now]);
}

function ls_account_key(): string
{
    $cfg = ls_cfg();
    $secret = trim((string)($cfg['accountSecret'] ?? ''));
    if ($secret !== '' && $secret !== 'REPLACE_WITH_64_HEX_RANDOM_SECRET') {
        return hash('sha256', 'ls-acct-v1|' . $secret, true);
    }
    $fallback = (string)($cfg['tokenHash'] ?? '') . '|' . (string)($cfg['db']['pass'] ?? '');
    return hash('sha256', 'ls-acct-fallback-v1|' . $fallback, true);
}

function ls_seal_json(array $data): string
{
    $key = ls_account_key();
    $iv = random_bytes(12);
    $tag = '';
    $plain = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
    if ($cipher === false) {
        throw new RuntimeException('Failed to encrypt account bundle.');
    }
    return json_encode([
        'v' => 1,
        'iv' => base64_encode($iv),
        'tag' => base64_encode($tag),
        'ct' => base64_encode($cipher),
    ], JSON_UNESCAPED_SLASHES);
}

function ls_unseal_json(?string $raw): ?array
{
    if (!$raw) return null;
    $env = json_decode($raw, true);
    if (!is_array($env) || empty($env['iv']) || empty($env['tag']) || empty($env['ct'])) {
        return null;
    }
    $key = ls_account_key();
    $iv = base64_decode((string)$env['iv'], true);
    $tag = base64_decode((string)$env['tag'], true);
    $ct = base64_decode((string)$env['ct'], true);
    if ($iv === false || $tag === false || $ct === false) return null;
    $plain = openssl_decrypt($ct, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($plain === false) return null;
    $decoded = json_decode($plain, true);
    return is_array($decoded) ? $decoded : null;
}

function ls_owner_email(PDO $pdo): string
{
    $metaEmail = trim((string)(ls_meta_get($pdo, 'owner_email') ?? ''));
    if ($metaEmail !== '') return strtolower($metaEmail);
    $cfgEmail = trim((string)(ls_cfg()['ownerEmail'] ?? ''));
    return strtolower($cfgEmail);
}

function ls_mask_email(string $email): string
{
    $parts = explode('@', $email, 2);
    if (count($parts) !== 2) return '***';
    $u = $parts[0];
    $prefix = substr($u, 0, min(2, strlen($u)));
    return $prefix . str_repeat('*', max(2, strlen($u) - strlen($prefix))) . '@' . $parts[1];
}

function ls_google_oauth_cfg(PDO $pdo): array
{
    $cfg = ls_cfg();
    $stored = ls_unseal_json(ls_meta_get($pdo, 'google_oauth_enc')) ?: [];
    $clientId = trim((string)($stored['clientId'] ?? $cfg['googleClientId'] ?? ''));
    $clientSecret = trim((string)($stored['clientSecret'] ?? $cfg['googleClientSecret'] ?? ''));
    return ['clientId' => $clientId, 'clientSecret' => $clientSecret];
}

function ls_http_request(string $url, string $method = 'GET', ?string $body = null, array $headers = []): array
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 15);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 8);
        curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        }
        if (!empty($headers)) {
            curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        }
        $resp = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($resp === false) {
            throw new RuntimeException('Upstream HTTP request failed: ' . $err);
        }
        return ['status' => $status, 'body' => (string)$resp];
    }

    $opts = [
        'http' => [
            'method' => $method,
            'timeout' => 15,
            'ignore_errors' => true,
            'header' => implode("\r\n", $headers),
        ],
    ];
    if ($body !== null) {
        $opts['http']['content'] = $body;
    }
    $ctx = stream_context_create($opts);
    $resp = @file_get_contents($url, false, $ctx);
    if ($resp === false) {
        throw new RuntimeException('Upstream HTTP request failed.');
    }
    $status = 200;
    if (!empty($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
        $status = (int)$m[1];
    }
    return ['status' => $status, 'body' => (string)$resp];
}

function ls_verify_google_id_token(string $idToken, string $expectedClientId = ''): array
{
    $idToken = trim($idToken);
    if ($idToken === '' || substr_count($idToken, '.') !== 2) {
        ls_json(400, ['ok' => false, 'error' => 'Invalid Google ID token format.']);
    }
    $res = ls_http_request('https://oauth2.googleapis.com/tokeninfo?id_token=' . rawurlencode($idToken), 'GET');
    $claims = json_decode($res['body'], true);
    if ($res['status'] !== 200 || !is_array($claims) || empty($claims['email'])) {
        ls_json(401, ['ok' => false, 'error' => 'Google rejected the sign-in token. Please try signing in again.']);
    }
    $verified = ($claims['email_verified'] ?? '') === true || ($claims['email_verified'] ?? '') === 'true';
    if (!$verified) {
        ls_json(401, ['ok' => false, 'error' => 'Google account email is not verified.']);
    }
    if ($expectedClientId !== '' && (($claims['aud'] ?? '') !== $expectedClientId)) {
        ls_json(401, ['ok' => false, 'error' => 'Google token audience mismatch.']);
    }
    $exp = (int)($claims['exp'] ?? 0);
    if ($exp > 0 && $exp < time() - 30) {
        ls_json(401, ['ok' => false, 'error' => 'Google sign-in token expired.']);
    }
    return [
        'email' => strtolower(trim((string)$claims['email'])),
        'name' => trim((string)($claims['name'] ?? '')),
        'picture' => trim((string)($claims['picture'] ?? '')),
        'sub' => trim((string)($claims['sub'] ?? '')),
    ];
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

$action = strtolower(trim((string)($_GET['action'] ?? 'health')));
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

try {
    if ($action === 'health') {
        ls_json(200, [
            'ok' => true,
            'app' => 'LyricStage Cloud',
            'version' => LS_CLOUD_VERSION,
            'serverTimeMs' => ls_now_ms(),
        ]);
    }

    if ($action === 'auth_config') {
        $pdo = ls_db();
        $owner = ls_owner_email($pdo);
        $gCfg = ls_google_oauth_cfg($pdo);
        $pwHash = ls_meta_get($pdo, 'account_password_hash') ?: (string)(ls_cfg()['accountPasswordHash'] ?? '');
        $hasBundle = ls_meta_get($pdo, 'account_bundle_enc') !== null;
        ls_json(200, [
            'ok' => true,
            'ownerEmailHint' => ls_mask_email($owner),
            'googleEnabled' => $gCfg['clientId'] !== '',
            'googleClientId' => $gCfg['clientId'],
            'passwordEnabled' => $pwHash !== '',
            'hasProfileBundle' => $hasBundle,
        ]);
    }

    if ($action === 'google_exchange' && $method === 'POST') {
        $pdo = ls_db();
        $body = json_decode((string)file_get_contents('php://input'), true);
        if (!is_array($body)) {
            ls_json(400, ['ok' => false, 'error' => 'Invalid JSON payload.']);
        }
        $code = trim((string)($body['code'] ?? ''));
        $codeVerifier = trim((string)($body['codeVerifier'] ?? ''));
        $redirectUri = trim((string)($body['redirectUri'] ?? ''));
        if ($code === '' || $redirectUri === '') {
            ls_json(400, ['ok' => false, 'error' => 'Missing OAuth code or redirectUri.']);
        }
        $gCfg = ls_google_oauth_cfg($pdo);
        if ($gCfg['clientId'] === '') {
            ls_json(400, ['ok' => false, 'error' => 'Google OAuth Client ID is not configured on this server yet.']);
        }
        $form = [
            'grant_type' => 'authorization_code',
            'code' => $code,
            'client_id' => $gCfg['clientId'],
            'redirect_uri' => $redirectUri,
        ];
        if ($gCfg['clientSecret'] !== '') {
            $form['client_secret'] = $gCfg['clientSecret'];
        }
        if ($codeVerifier !== '') {
            $form['code_verifier'] = $codeVerifier;
        }
        $tokRes = ls_http_request(
            'https://oauth2.googleapis.com/token',
            'POST',
            http_build_query($form),
            ['Content-Type: application/x-www-form-urlencoded']
        );
        $tokJson = json_decode($tokRes['body'], true);
        if ($tokRes['status'] !== 200 || !is_array($tokJson) || empty($tokJson['id_token'])) {
            $gErr = is_array($tokJson) ? (string)($tokJson['error_description'] ?? $tokJson['error'] ?? 'Token exchange failed') : 'Token exchange failed';
            ls_json(401, ['ok' => false, 'error' => 'Google sign-in failed: ' . $gErr]);
        }
        $claims = ls_verify_google_id_token((string)$tokJson['id_token'], $gCfg['clientId']);
        $owner = ls_owner_email($pdo);
        if ($claims['email'] !== $owner) {
            usleep(400000);
            ls_json(403, ['ok' => false, 'error' => 'This Google account (' . $claims['email'] . ') is not authorized for this LyricStage library.']);
        }
        $bundle = ls_unseal_json(ls_meta_get($pdo, 'account_bundle_enc'));
        if (!$bundle || empty($bundle['cloudDbToken'])) {
            ls_json(404, ['ok' => false, 'error' => 'Account verified, but no synced connection bundle is stored on the server yet.']);
        }
        ls_json(200, [
            'ok' => true,
            'account' => [
                'email' => $claims['email'],
                'name' => $claims['name'] ?: $claims['email'],
                'picture' => $claims['picture'],
                'provider' => 'google',
            ],
            'bundle' => $bundle,
        ]);
    }

    if ($action === 'google_login' && $method === 'POST') {
        $pdo = ls_db();
        $body = json_decode((string)file_get_contents('php://input'), true);
        $idToken = is_array($body) ? trim((string)($body['idToken'] ?? '')) : '';
        $gCfg = ls_google_oauth_cfg($pdo);
        $claims = ls_verify_google_id_token($idToken, $gCfg['clientId']);
        $owner = ls_owner_email($pdo);
        if ($claims['email'] !== $owner) {
            usleep(400000);
            ls_json(403, ['ok' => false, 'error' => 'This Google account (' . $claims['email'] . ') is not authorized for this LyricStage library.']);
        }
        $bundle = ls_unseal_json(ls_meta_get($pdo, 'account_bundle_enc'));
        if (!$bundle || empty($bundle['cloudDbToken'])) {
            ls_json(404, ['ok' => false, 'error' => 'Account verified, but no synced connection bundle is stored on the server yet.']);
        }
        ls_json(200, [
            'ok' => true,
            'account' => [
                'email' => $claims['email'],
                'name' => $claims['name'] ?: $claims['email'],
                'picture' => $claims['picture'],
                'provider' => 'google',
            ],
            'bundle' => $bundle,
        ]);
    }

    if ($action === 'account_login' && $method === 'POST') {
        $pdo = ls_db();
        $body = json_decode((string)file_get_contents('php://input'), true);
        if (!is_array($body)) {
            ls_json(400, ['ok' => false, 'error' => 'Invalid JSON payload.']);
        }
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $password = (string)($body['password'] ?? '');
        $owner = ls_owner_email($pdo);
        $pwHash = ls_meta_get($pdo, 'account_password_hash') ?: (string)(ls_cfg()['accountPasswordHash'] ?? '');
        if ($pwHash === '') {
            ls_json(400, ['ok' => false, 'error' => 'Account password login is not configured yet.']);
        }
        if ($email !== $owner || !password_verify($password, $pwHash)) {
            usleep(450000);
            ls_json(401, ['ok' => false, 'error' => 'Invalid email or password.']);
        }
        $bundle = ls_unseal_json(ls_meta_get($pdo, 'account_bundle_enc'));
        if (!$bundle || empty($bundle['cloudDbToken'])) {
            ls_json(404, ['ok' => false, 'error' => 'Login succeeded, but no synced connection bundle is stored on the server yet.']);
        }
        ls_json(200, [
            'ok' => true,
            'account' => [
                'email' => $owner,
                'name' => (string)($bundle['accountName'] ?? $owner),
                'picture' => (string)($bundle['accountPicture'] ?? ''),
                'provider' => 'password',
            ],
            'bundle' => $bundle,
        ]);
    }

    ls_require_auth();
    $pdo = ls_db();

    if ($action === 'status') {
        $songsCount = (int)$pdo->query('SELECT COUNT(*) FROM ls_songs')->fetchColumn();
        $plCount = (int)$pdo->query('SELECT COUNT(*) FROM ls_playlists')->fetchColumn();
        $inv = ls_build_media_inventory($pdo);
        $audioCount = 0;
        $coverCount = 0;
        $totalBytes = 0;
        foreach ($inv as $item) {
            if ($item['hasAudio']) {
                $audioCount++;
                $totalBytes += (int)$item['audioSizeBytes'];
            }
            if ($item['hasCover']) {
                $coverCount++;
                $totalBytes += (int)$item['coverSizeBytes'];
            }
        }
        ls_json(200, [
            'ok' => true,
            'app' => 'LyricStage Cloud',
            'version' => LS_CLOUD_VERSION,
            'phpVersion' => PHP_VERSION,
            'uploadMaxFilesize' => ini_get('upload_max_filesize'),
            'postMaxSize' => ini_get('post_max_size'),
            'songsCount' => $songsCount,
            'playlistsCount' => $plCount,
            'audioCount' => $audioCount,
            'coverCount' => $coverCount,
            'totalMediaBytes' => $totalBytes,
            'freeDiskBytes' => @disk_free_space(ls_storage_root()) ?: 0,
            'serverTimeMs' => ls_now_ms(),
        ]);
    }

    if ($action === 'exchange' && $method === 'POST') {
        $rawBody = (string)file_get_contents('php://input');
        $body = json_decode($rawBody, true);
        if (!is_array($body)) {
            ls_json(400, ['ok' => false, 'error' => 'Invalid JSON payload for exchange.']);
        }

        $clientInv = isset($body['audioInventory']) && is_array($body['audioInventory'])
            ? $body['audioInventory']
            : [];

        $pdo->beginTransaction();
        try {
            // 1) Load & merge tombstones (180-day TTL)
            $cutoff = ls_now_ms() - (180 * 24 * 60 * 60 * 1000);
            $pdo->prepare('DELETE FROM ls_tombstones WHERE deleted_at < ?')->execute([$cutoff]);

            $delSongs = [];
            $delPls = [];
            foreach ($pdo->query('SELECT kind, item_id, deleted_at FROM ls_tombstones')->fetchAll() as $row) {
                if ($row['kind'] === 'song') {
                    $delSongs[$row['item_id']] = (int)$row['deleted_at'];
                } else {
                    $delPls[$row['item_id']] = (int)$row['deleted_at'];
                }
            }

            $tombUpsert = $pdo->prepare("
                INSERT INTO ls_tombstones (kind, item_id, deleted_at)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE deleted_at = GREATEST(deleted_at, VALUES(deleted_at))
            ");
            if (isset($body['deletedSongs']) && is_array($body['deletedSongs'])) {
                foreach ($body['deletedSongs'] as $k => $v) {
                    $sid = ls_safe_id((string)$k);
                    $ts = ls_to_epoch_ms($v);
                    if ($sid !== '' && $ts > ($delSongs[$sid] ?? 0) && $ts >= $cutoff) {
                        $delSongs[$sid] = $ts;
                        $tombUpsert->execute(['song', $sid, $ts]);
                    }
                }
            }
            if (isset($body['deletedPlaylists']) && is_array($body['deletedPlaylists'])) {
                foreach ($body['deletedPlaylists'] as $k => $v) {
                    $pid = ls_safe_id((string)$k);
                    $ts = ls_to_epoch_ms($v);
                    if ($pid !== '' && $ts > ($delPls[$pid] ?? 0) && $ts >= $cutoff) {
                        $delPls[$pid] = $ts;
                        $tombUpsert->execute(['playlist', $pid, $ts]);
                    }
                }
            }

            // 2) Load existing songs & prune tombstoned ones
            $songMap = [];
            $extToId = [];
            $added = 0;
            $updated = 0;
            $deleted = 0;
            $changed = false;
            $mediaToDelete = [];

            foreach ($pdo->query('SELECT id, updated_at, payload_json FROM ls_songs')->fetchAll() as $r) {
                $s = json_decode($r['payload_json'], true);
                if (!is_array($s)) continue;
                $sid = (string)$r['id'];
                $sUpd = ls_to_epoch_ms($s['updatedAt'] ?? $r['updated_at']);
                if (($delSongs[$sid] ?? 0) > $sUpd) {
                    $pdo->prepare('DELETE FROM ls_songs WHERE id = ?')->execute([$sid]);
                    $mediaToDelete[] = $sid;
                    $deleted++;
                    $changed = true;
                    continue;
                }
                $songMap[$sid] = ls_strip_local_fields($s);
                $ek = ls_ext_key($s);
                if ($ek !== '') $extToId[$ek] = $sid;
            }

            // 3) Merge incoming songs
            $idRemap = [];
            $songUpsert = $pdo->prepare("
                INSERT INTO ls_songs (id, source, external_id, title, artist, timing_source, favorite, play_count, created_at, updated_at, payload_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    source = VALUES(source),
                    external_id = VALUES(external_id),
                    title = VALUES(title),
                    artist = VALUES(artist),
                    timing_source = VALUES(timing_source),
                    favorite = VALUES(favorite),
                    play_count = VALUES(play_count),
                    created_at = VALUES(created_at),
                    updated_at = VALUES(updated_at),
                    payload_json = VALUES(payload_json)
            ");

            $incomingSongs = isset($body['songs']) && is_array($body['songs']) ? $body['songs'] : [];
            foreach ($incomingSongs as $rawInc) {
                if (!is_array($rawInc)) continue;
                $incId = ls_safe_id((string)($rawInc['id'] ?? ''));
                if ($incId === '') continue;
                $inc = ls_strip_local_fields($rawInc);
                $inc['id'] = $incId;
                $incUpd = (int)$inc['updatedAt'];
                if (($delSongs[$incId] ?? 0) > $incUpd) {
                    continue;
                }

                $ek = ls_ext_key($inc);
                $existingId = isset($songMap[$incId])
                    ? $incId
                    : ($ek !== '' && isset($extToId[$ek]) ? $extToId[$ek] : null);

                if ($existingId !== null) {
                    if ($existingId !== $incId) {
                        $idRemap[$incId] = $existingId;
                    }
                    $prev = $songMap[$existingId];
                    $merged = ls_merge_two_songs($prev, $inc);
                    if (json_encode($prev) !== json_encode($merged)) {
                        $songMap[$existingId] = $merged;
                        $songUpsert->execute([
                            $existingId,
                            substr((string)($merged['source'] ?? 'local'), 0, 32),
                            substr((string)($merged['externalId'] ?? $merged['youtubeId'] ?? ''), 0, 128),
                            substr((string)($merged['title'] ?? ''), 0, 512),
                            substr((string)($merged['artist'] ?? ''), 0, 255),
                            substr((string)($merged['timingSource'] ?? 'none'), 0, 32),
                            !empty($merged['favorite']) ? 1 : 0,
                            (int)($merged['playCount'] ?? 0),
                            (int)($merged['createdAt'] ?? 0),
                            (int)($merged['updatedAt'] ?? 0),
                            json_encode($merged, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                        ]);
                        $updated++;
                        $changed = true;
                    }
                } else {
                    $songMap[$incId] = $inc;
                    if ($ek !== '') $extToId[$ek] = $incId;
                    $songUpsert->execute([
                        $incId,
                        substr((string)($inc['source'] ?? 'local'), 0, 32),
                        substr((string)($inc['externalId'] ?? $inc['youtubeId'] ?? ''), 0, 128),
                        substr((string)($inc['title'] ?? ''), 0, 512),
                        substr((string)($inc['artist'] ?? ''), 0, 255),
                        substr((string)($inc['timingSource'] ?? 'none'), 0, 32),
                        !empty($inc['favorite']) ? 1 : 0,
                        (int)($inc['playCount'] ?? 0),
                        (int)($inc['createdAt'] ?? 0),
                        (int)($inc['updatedAt'] ?? 0),
                        json_encode($inc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                    ]);
                    $added++;
                    $changed = true;
                }
            }

            // 4) Playlists merge
            $plMap = [];
            foreach ($pdo->query('SELECT id, updated_at, payload_json FROM ls_playlists')->fetchAll() as $r) {
                $p = json_decode($r['payload_json'], true);
                if (!is_array($p)) continue;
                $pid = (string)$r['id'];
                $pUpd = ls_to_epoch_ms($p['updatedAt'] ?? $r['updated_at']);
                if (($delPls[$pid] ?? 0) > $pUpd) {
                    $pdo->prepare('DELETE FROM ls_playlists WHERE id = ?')->execute([$pid]);
                    $changed = true;
                    continue;
                }
                $plMap[$pid] = $p;
            }

            $plUpsert = $pdo->prepare("
                INSERT INTO ls_playlists (id, name, created_at, updated_at, payload_json)
                VALUES (?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    name = VALUES(name),
                    created_at = VALUES(created_at),
                    updated_at = VALUES(updated_at),
                    payload_json = VALUES(payload_json)
            ");
            $incomingPls = isset($body['playlists']) && is_array($body['playlists']) ? $body['playlists'] : [];
            foreach ($incomingPls as $rawPl) {
                if (!is_array($rawPl)) continue;
                $pid = ls_safe_id((string)($rawPl['id'] ?? ''));
                if ($pid === '') continue;
                $pUpd = ls_to_epoch_ms($rawPl['updatedAt'] ?? $rawPl['createdAt'] ?? ls_now_ms());
                if (($delPls[$pid] ?? 0) > $pUpd) continue;

                $remappedIds = [];
                foreach ((array)($rawPl['songIds'] ?? []) as $sid) {
                    $mapped = $idRemap[(string)$sid] ?? (string)$sid;
                    if (isset($songMap[$mapped]) && !in_array($mapped, $remappedIds, true)) {
                        $remappedIds[] = $mapped;
                    }
                }
                $prev = $plMap[$pid] ?? null;
                $prevUpd = $prev ? ls_to_epoch_ms($prev['updatedAt'] ?? 0) : -1;
                if ($prev === null || $pUpd > $prevUpd) {
                    $cleanPl = [
                        'id' => $pid,
                        'name' => (string)($rawPl['name'] ?? 'Playlist'),
                        'color' => (string)($rawPl['color'] ?? ''),
                        'songIds' => $remappedIds,
                        'createdAt' => ls_to_epoch_ms($rawPl['createdAt'] ?? $pUpd),
                        'updatedAt' => $pUpd,
                    ];
                    $plMap[$pid] = $cleanPl;
                    $plUpsert->execute([
                        $pid,
                        substr($cleanPl['name'], 0, 255),
                        (int)$cleanPl['createdAt'],
                        (int)$cleanPl['updatedAt'],
                        json_encode($cleanPl, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                    ]);
                    $changed = true;
                }
            }

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }

        // Remove disk files for tombstoned songs after commit
        foreach ($mediaToDelete as $deadId) {
            ls_delete_song_media($pdo, $deadId);
        }

        // 5) Compute audio & cover deltas (also supports remapped duplicate IDs & MP3 upgrade!)
        $serverInv = ls_build_media_inventory($pdo);
        $remappedClientInv = [];
        foreach ($clientInv as $cid => $cval) {
            if (!is_array($cval)) continue;
            $canonId = $idRemap[(string)$cid] ?? (string)$cid;
            if (!isset($remappedClientInv[$canonId]) || !empty($cval['hasAudio'])) {
                $remappedClientInv[$canonId] = $cval + ['clientSongId' => (string)$cid];
            }
        }

        $availableAudio = [];
        $missingAudio = [];
        $availableCovers = [];
        $missingCovers = [];

        foreach ($songMap as $sid => $song) {
            $srv = $serverInv[$sid] ?? ['hasAudio' => false, 'audioExt' => '', 'audioSizeBytes' => 0, 'audioMime' => '', 'hasCover' => false, 'coverExt' => ''];
            $cli = $remappedClientInv[$sid] ?? ['hasAudio' => false, 'audioExt' => '', 'hasCover' => false, 'clientSongId' => $sid];
            $srvExt = strtolower((string)($srv['audioExt'] ?? ''));
            $cliExt = strtolower((string)($cli['audioExt'] ?? ''));

            if (!empty($srv['hasAudio']) && empty($cli['hasAudio'])) {
                $availableAudio[] = [
                    'id' => $sid,
                    'clientSongId' => $cli['clientSongId'] ?? $sid,
                    'ext' => $srvExt ?: '.mp3',
                    'mimeType' => $srv['audioMime'] ?: 'audio/mpeg',
                    'sizeBytes' => (int)$srv['audioSizeBytes'],
                    'source' => (string)($song['source'] ?? 'local'),
                    'upgradeToMp3' => false,
                ];
            } elseif (!empty($srv['hasAudio']) && !empty($cli['hasAudio']) && $srvExt === '.mp3' && $cliExt !== '' && $cliExt !== '.mp3') {
                // Server already has a clean MP3 while client only has M4A/WebM -> offer upgrade
                $availableAudio[] = [
                    'id' => $sid,
                    'clientSongId' => $cli['clientSongId'] ?? $sid,
                    'ext' => '.mp3',
                    'mimeType' => 'audio/mpeg',
                    'sizeBytes' => (int)$srv['audioSizeBytes'],
                    'source' => (string)($song['source'] ?? 'local'),
                    'upgradeToMp3' => true,
                ];
            } elseif (empty($srv['hasAudio']) && !empty($cli['hasAudio'])) {
                $missingAudio[] = [
                    'id' => $sid,
                    'clientSongId' => $cli['clientSongId'] ?? $sid,
                ];
            } elseif (!empty($srv['hasAudio']) && !empty($cli['hasAudio']) && $cliExt === '.mp3' && $srvExt !== '.mp3') {
                // Client has a real MP3 while server only holds M4A/WebM -> request upgrade!
                $missingAudio[] = [
                    'id' => $sid,
                    'clientSongId' => $cli['clientSongId'] ?? $sid,
                    'upgradeToMp3' => true,
                ];
            }

            if (!empty($srv['hasCover']) && empty($cli['hasCover'])) {
                $availableCovers[] = [
                    'id' => $sid,
                    'clientSongId' => $cli['clientSongId'] ?? $sid,
                    'ext' => (string)($srv['coverExt'] ?: '.jpg'),
                ];
            } elseif (empty($srv['hasCover']) && !empty($cli['hasCover'])) {
                $missingCovers[] = [
                    'id' => $sid,
                    'clientSongId' => $cli['clientSongId'] ?? $sid,
                ];
            }
        }

        $songsOut = array_values($songMap);
        usort($songsOut, static fn(array $a, array $b): int => ((int)($b['updatedAt'] ?? 0)) <=> ((int)($a['updatedAt'] ?? 0)));

        ls_json(200, [
            'ok' => true,
            'version' => LS_CLOUD_VERSION,
            'summary' => [
                'added' => $added,
                'updated' => $updated,
                'deleted' => $deleted,
                'changed' => $changed,
            ],
            'idRemap' => (object)$idRemap,
            'snapshot' => [
                'app' => 'LyricStage',
                'schemaVersion' => 3,
                'updatedAt' => ls_now_ms(),
                'songs' => $songsOut,
                'playlists' => array_values($plMap),
                'deletedSongs' => (object)$delSongs,
                'deletedPlaylists' => (object)$delPls,
            ],
            'availableAudioOnServer' => $availableAudio,
            'missingAudioOnServer' => $missingAudio,
            'availableCoversOnServer' => $availableCovers,
            'missingCoversOnServer' => $missingCovers,
            'serverInventory' => (object)$serverInv,
        ]);
    }

    if ($action === 'upload_media' && $method === 'POST') {
        $songId = ls_safe_id((string)($_GET['songId'] ?? $_POST['songId'] ?? ''));
        $kind = strtolower(trim((string)($_GET['kind'] ?? $_POST['kind'] ?? 'audio')));
        $extHint = (string)($_GET['ext'] ?? $_POST['ext'] ?? '');
        if ($songId === '' || ($kind !== 'audio' && $kind !== 'cover')) {
            ls_json(400, ['ok' => false, 'error' => 'Invalid songId or kind (audio|cover).']);
        }

        $tmpDir = ls_storage_root() . '/_tmp';
        if (!is_dir($tmpDir)) @mkdir($tmpDir, 0750, true);
        $tmpFile = $tmpDir . '/single_' . bin2hex(random_bytes(8)) . '.tmp';

        $fileEntry = $_FILES['file'] ?? $_FILES['audio'] ?? $_FILES['cover'] ?? null;
        if (is_array($fileEntry) && isset($fileEntry['tmp_name']) && is_uploaded_file($fileEntry['tmp_name'])) {
            if (($fileEntry['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK) {
                ls_json(400, ['ok' => false, 'error' => 'Multipart upload error code: ' . $fileEntry['error']]);
            }
            if ($extHint === '' && !empty($fileEntry['name'])) {
                $extHint = '.' . pathinfo((string)$fileEntry['name'], PATHINFO_EXTENSION);
            }
            move_uploaded_file($fileEntry['tmp_name'], $tmpFile);
        } else {
            $inp = fopen('php://input', 'rb');
            $out = fopen($tmpFile, 'wb');
            if (!$inp || !$out) {
                ls_json(500, ['ok' => false, 'error' => 'Cannot stream request body.']);
            }
            stream_copy_to_stream($inp, $out);
            fclose($inp);
            fclose($out);
        }

        $res = ls_store_validated_media($pdo, $songId, $kind, $extHint, $tmpFile);
        ls_json(200, $res);
    }

    if ($action === 'upload_chunk' && $method === 'POST') {
        ls_cleanup_stale_tmp();
        $songId = ls_safe_id((string)($_GET['songId'] ?? $_POST['songId'] ?? ''));
        $uploadId = ls_safe_id((string)($_GET['uploadId'] ?? $_POST['uploadId'] ?? ''));
        $kind = strtolower(trim((string)($_GET['kind'] ?? $_POST['kind'] ?? 'audio')));
        $extHint = (string)($_GET['ext'] ?? $_POST['ext'] ?? '');
        $chunkIndex = (int)($_GET['chunkIndex'] ?? $_POST['chunkIndex'] ?? -1);
        $totalChunks = (int)($_GET['totalChunks'] ?? $_POST['totalChunks'] ?? 0);

        if ($songId === '' || $uploadId === '' || ($kind !== 'audio' && $kind !== 'cover')) {
            ls_json(400, ['ok' => false, 'error' => 'Missing or invalid uploadId/songId/kind.']);
        }
        if ($totalChunks < 1 || $totalChunks > 200 || $chunkIndex < 0 || $chunkIndex >= $totalChunks) {
            ls_json(400, ['ok' => false, 'error' => 'Invalid chunkIndex/totalChunks.']);
        }

        $uDir = ls_storage_root() . '/_tmp/' . $uploadId;
        if (!is_dir($uDir)) @mkdir($uDir, 0750, true);
        @touch($uDir);
        $partPath = $uDir . '/part_' . str_pad((string)$chunkIndex, 4, '0', STR_PAD_LEFT);

        $chunkEntry = $_FILES['chunk'] ?? $_FILES['file'] ?? null;
        if (is_array($chunkEntry) && isset($chunkEntry['tmp_name']) && is_uploaded_file($chunkEntry['tmp_name'])) {
            move_uploaded_file($chunkEntry['tmp_name'], $partPath);
        } else {
            $inp = fopen('php://input', 'rb');
            $out = fopen($partPath, 'wb');
            if (!$inp || !$out) {
                ls_json(500, ['ok' => false, 'error' => 'Cannot store chunk.']);
            }
            stream_copy_to_stream($inp, $out);
            fclose($inp);
            fclose($out);
        }

        $maxChunk = (int)(ls_cfg()['maxChunkBytes'] ?? 8 * 1024 * 1024);
        $partSize = (int)(@filesize($partPath) ?: 0);
        if ($partSize <= 0 || $partSize > $maxChunk) {
            @unlink($partPath);
            ls_json(400, ['ok' => false, 'error' => 'Chunk empty or exceeds maxChunkBytes.']);
        }

        // Check whether all chunks are present
        $allReady = true;
        for ($i = 0; $i < $totalChunks; $i++) {
            if (!is_file($uDir . '/part_' . str_pad((string)$i, 4, '0', STR_PAD_LEFT))) {
                $allReady = false;
                break;
            }
        }
        if (!$allReady) {
            ls_json(200, [
                'ok' => true,
                'complete' => false,
                'uploadId' => $uploadId,
                'chunkIndex' => $chunkIndex,
                'totalChunks' => $totalChunks,
                'chunkBytes' => $partSize,
            ]);
        }

        $assembled = $uDir . '/assembled.tmp';
        $out = fopen($assembled, 'wb');
        if (!$out) {
            ls_rrmdir($uDir);
            ls_json(500, ['ok' => false, 'error' => 'Cannot assemble upload chunks.']);
        }
        for ($i = 0; $i < $totalChunks; $i++) {
            $pp = $uDir . '/part_' . str_pad((string)$i, 4, '0', STR_PAD_LEFT);
            $in = fopen($pp, 'rb');
            if ($in) {
                stream_copy_to_stream($in, $out);
                fclose($in);
            }
        }
        fclose($out);

        try {
            $res = ls_store_validated_media($pdo, $songId, $kind, $extHint, $assembled);
        } finally {
            ls_rrmdir($uDir);
        }
        $res['complete'] = true;
        ls_json(200, $res);
    }

    if ($action === 'download_media' && ($method === 'GET' || $method === 'HEAD')) {
        $songId = ls_safe_id((string)($_GET['songId'] ?? ''));
        $kind = strtolower(trim((string)($_GET['kind'] ?? 'audio')));
        if ($songId === '' || ($kind !== 'audio' && $kind !== 'cover')) {
            ls_json(400, ['ok' => false, 'error' => 'Invalid songId or kind.']);
        }
        $st = $pdo->prepare('SELECT file_name, ext, mime_type, size_bytes, sha256 FROM ls_media WHERE song_id = ? AND kind = ?');
        $st->execute([$songId, $kind]);
        $row = $st->fetch();
        if (!$row) {
            ls_json(404, ['ok' => false, 'error' => 'Media not found on server.']);
        }
        $path = ls_storage_root() . '/' . $songId . '/' . basename((string)$row['file_name']);
        if (!is_file($path)) {
            ls_json(404, ['ok' => false, 'error' => 'Media file missing on disk.']);
        }

        $total = (int)filesize($path);
        header('Content-Type: ' . $row['mime_type']);
        header('Accept-Ranges: bytes');
        header('Cache-Control: private, max-age=86400');
        if (!empty($row['sha256'])) {
            header('ETag: "' . $row['sha256'] . '"');
        }
        header('X-LyricStage-Ext: ' . $row['ext']);

        if ($method === 'HEAD') {
            header('Content-Length: ' . $total);
            http_response_code(200);
            exit;
        }

        $range = (string)($_SERVER['HTTP_RANGE'] ?? '');
        if ($range !== '' && preg_match('/^bytes=(\d*)-(\d*)$/', trim($range), $m)) {
            $start = $m[1] !== '' ? (int)$m[1] : 0;
            $end = $m[2] !== '' ? min($total - 1, (int)$m[2]) : $total - 1;
            if ($start >= $total || $end < $start) {
                header("Content-Range: bytes */{$total}");
                http_response_code(416);
                exit;
            }
            $len = $end - $start + 1;
            http_response_code(206);
            header("Content-Range: bytes {$start}-{$end}/{$total}");
            header("Content-Length: {$len}");
            $fp = fopen($path, 'rb');
            fseek($fp, $start);
            $rem = $len;
            while ($rem > 0 && !feof($fp)) {
                $buf = fread($fp, min(65536, $rem));
                if ($buf === false) break;
                echo $buf;
                $rem -= strlen($buf);
            }
            fclose($fp);
            exit;
        }

        header("Content-Length: {$total}");
        readfile($path);
        exit;
    }

    if ($action === 'delete_media' && ($method === 'DELETE' || $method === 'POST')) {
        $songId = ls_safe_id((string)($_GET['songId'] ?? ''));
        if ($songId === '') {
            ls_json(400, ['ok' => false, 'error' => 'Invalid songId.']);
        }
        ls_delete_song_media($pdo, $songId);
        ls_json(200, ['ok' => true, 'songId' => $songId]);
    }

    if ($action === 'vault') {
        if ($method === 'GET') {
            $st = $pdo->prepare('SELECT meta_value, updated_at FROM ls_meta WHERE meta_key = ?');
            $st->execute(['vault_enc']);
            $row = $st->fetch();
            if (!$row) {
                ls_json(404, ['ok' => false, 'error' => 'No encrypted vault stored yet.']);
            }
            ls_json(200, [
                'ok' => true,
                'vault' => json_decode((string)$row['meta_value'], true),
                'updatedAt' => (int)$row['updated_at'],
            ]);
        } elseif ($method === 'POST') {
            $raw = (string)file_get_contents('php://input');
            $env = json_decode($raw, true);
            if (!is_array($env) || ($env['format'] ?? '') !== 'ls-vault-v1') {
                ls_json(400, ['ok' => false, 'error' => 'Expected ls-vault-v1 encrypted JSON envelope.']);
            }
            $now = ls_now_ms();
            $st = $pdo->prepare("
                INSERT INTO ls_meta (meta_key, meta_value, updated_at)
                VALUES ('vault_enc', ?, ?)
                ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)
            ");
            $st->execute([json_encode($env, JSON_UNESCAPED_SLASHES), $now]);
            ls_json(200, ['ok' => true, 'updatedAt' => $now]);
        }
    }

    if ($action === 'save_account_bundle' && $method === 'POST') {
        $raw = (string)file_get_contents('php://input');
        $body = json_decode($raw, true);
        if (!is_array($body)) {
            ls_json(400, ['ok' => false, 'error' => 'Invalid JSON payload.']);
        }
        $saved = [];
        if (isset($body['ownerEmail']) && is_string($body['ownerEmail'])) {
            $em = strtolower(trim($body['ownerEmail']));
            if ($em !== '' && str_contains($em, '@')) {
                ls_meta_set($pdo, 'owner_email', $em);
                $saved[] = 'ownerEmail';
            }
        }
        if (isset($body['password']) && is_string($body['password']) && strlen($body['password']) >= 4) {
            $hash = password_hash($body['password'], PASSWORD_DEFAULT);
            ls_meta_set($pdo, 'account_password_hash', $hash);
            $saved[] = 'password';
        }
        if (array_key_exists('googleClientId', $body) || array_key_exists('googleClientSecret', $body)) {
            $cur = ls_google_oauth_cfg($pdo);
            $newCid = array_key_exists('googleClientId', $body)
                ? trim((string)$body['googleClientId'])
                : $cur['clientId'];
            $newSec = array_key_exists('googleClientSecret', $body)
                ? trim((string)$body['googleClientSecret'])
                : $cur['clientSecret'];
            ls_meta_set($pdo, 'google_oauth_enc', ls_seal_json([
                'clientId' => $newCid,
                'clientSecret' => $newSec,
            ]));
            $saved[] = 'googleOAuth';
        }
        if (isset($body['bundle']) && is_array($body['bundle'])) {
            ls_meta_set($pdo, 'account_bundle_enc', ls_seal_json($body['bundle']));
            $saved[] = 'bundle';
        }
        ls_json(200, [
            'ok' => true,
            'saved' => $saved,
            'ownerEmail' => ls_owner_email($pdo),
            'googleEnabled' => ls_google_oauth_cfg($pdo)['clientId'] !== '',
            'passwordEnabled' => (ls_meta_get($pdo, 'account_password_hash') ?: '') !== '',
            'hasProfileBundle' => ls_meta_get($pdo, 'account_bundle_enc') !== null,
        ]);
    }

    ls_json(404, ['ok' => false, 'error' => "Unknown action '{$action}'."]);
} catch (Throwable $e) {
    ls_json(500, ['ok' => false, 'error' => 'Server error: ' . $e->getMessage()]);
}
