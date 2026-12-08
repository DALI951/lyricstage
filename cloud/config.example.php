<?php
/**
 * LyricStage Cloud Sync & Media Storage API — configuration template.
 *
 * Copy to config.php on the server (or run `python scripts/deploy-cloud.py`).
 * config.php is blocked by .htaccess and gitignored — NEVER commit real credentials.
 */
return [
    'db' => [
        'host'    => 'localhost',
        'name'    => 'YOUR_DB_NAME',
        'user'    => 'YOUR_DB_USER',
        'pass'    => 'YOUR_DB_PASS',
        'charset' => 'utf8mb4',
    ],
    // SHA-256 hex digest of your 64-char random Bearer / X-LyricStage-Token secret.
    // Generate token:  python -c "import secrets,hashlib; t=secrets.token_hex(32); print('token:',t); print('hash:',hashlib.sha256(t.encode()).hexdigest())"
    'tokenHash' => 'REPLACE_WITH_SHA256_HEX_OF_API_TOKEN',
    // Account login (zero-Firebase Google OAuth 2.0 + email/password fallback)
    'ownerEmail' => 'minod9349@gmail.com',
    // 64-hex random key used to AES-256-GCM encrypt your synced account bundle at rest in MySQL
    'accountSecret' => 'REPLACE_WITH_64_HEX_RANDOM_SECRET',
    // Optional Google OAuth 2.0 Desktop Client ID & Secret (can also be set later from LyricStage Settings)
    'googleClientId' => '',
    'googleClientSecret' => '',
    'maxAudioBytes' => 80 * 1024 * 1024, // 80 MB per track
    'maxCoverBytes' => 12 * 1024 * 1024, // 12 MB per cover image
    'maxChunkBytes' => 8 * 1024 * 1024,  // 8 MB per upload chunk
];
