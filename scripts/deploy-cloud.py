#!/usr/bin/env python3
"""Deploy LyricStage Cloud Sync & MP3 Storage API (PHP + MySQL) via SFTP.

Stores ZERO secrets in this script or in Git:
  - Reads SFTP/DB credentials from env vars (LYRICSTAGE_SFTP_HOST, LYRICSTAGE_SFTP_USER,
    LYRICSTAGE_SFTP_PASS, LYRICSTAGE_DB_HOST, LYRICSTAGE_DB_NAME, LYRICSTAGE_DB_USER,
    LYRICSTAGE_DB_PASS), OR pass `--from-streamhub F:\\Projects\\streamhub` locally.
  - Generates a persistent 64-hex API token (reusing existing token from local
    data/settings.json if already set), stores ONLY its SHA-256 hash on the server's
    config.php, and writes the endpoint URL + token into local gitignored settings.json
    (and portable copy's data/settings.json if present).
"""
import argparse
import hashlib
import json
import os
import pathlib
import re
import secrets
import sys
import urllib.request
import paramiko

ROOT = pathlib.Path(__file__).resolve().parent.parent
CLOUD_DIR = ROOT / "cloud"
DEFAULT_REMOTE_DIR = "/public_html/lyricstage"
DEFAULT_PUBLIC_URL = ""
DEFAULT_PORTABLE_SETTINGS = pathlib.Path.home() / "Documents" / "lyricstage-windows-portable" / "data" / "settings.json"


def load_creds_from_streamhub(sh_dir: pathlib.Path) -> dict:
    upload_py = sh_dir / "upload.py"
    cfg_php = sh_dir / "config.php"
    if not upload_py.is_file() or not cfg_php.is_file():
        raise FileNotFoundError(f"Expected upload.py and config.php inside {sh_dir}")
    utxt = upload_py.read_text(encoding="utf-8", errors="replace")
    ctxt = cfg_php.read_text(encoding="utf-8", errors="replace")

    def grab(pattern, text, label):
        m = re.search(pattern, text)
        if not m:
            raise ValueError(f"Could not parse {label}")
        return m.group(1)

    return {
        "sftp_host": grab(r'HOST\s*=\s*["\']([^"\']+)["\']', utxt, "SFTP HOST"),
        "sftp_user": grab(r'USER\s*=\s*["\']([^"\']+)["\']', utxt, "SFTP USER"),
        "sftp_pass": grab(r'PASS\s*=\s*["\']([^"\']+)["\']', utxt, "SFTP PASS"),
        "db_host": grab(r"'host'\s*=>\s*'([^']+)'", ctxt, "DB host"),
        "db_name": grab(r"'name'\s*=>\s*'([^']+)'", ctxt, "DB name"),
        "db_user": grab(r"'user'\s*=>\s*'([^']+)'", ctxt, "DB user"),
        "db_pass": grab(r"'pass'\s*=>\s*'([^']+)'", ctxt, "DB pass"),
    }


def load_json_safe(p: pathlib.Path) -> dict:
    if p.is_file():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {}


def save_json_atomic(p: pathlib.Path, data: dict) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    tmp.replace(p)


def php_str(s: str) -> str:
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


def ensure_remote_dir(sftp: paramiko.SFTPClient, remote_path: str) -> None:
    try:
        sftp.stat(remote_path)
    except FileNotFoundError:
        sftp.mkdir(remote_path)


def main() -> int:
    ap = argparse.ArgumentParser(description="Deploy LyricStage PHP+MySQL cloud backend via SFTP")
    ap.add_argument("--from-streamhub", type=str, default="", help="Local StreamHub folder containing upload.py & config.php")
    ap.add_argument("--remote-dir", type=str, default=os.environ.get("LYRICSTAGE_REMOTE_DIR", DEFAULT_REMOTE_DIR))
    ap.add_argument("--public-url", type=str, default=os.environ.get("LYRICSTAGE_CLOUD_DB_URL", DEFAULT_PUBLIC_URL))
    ap.add_argument("--rotate-token", action="store_true", help="Generate a brand-new API token")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if args.from_streamhub:
        creds = load_creds_from_streamhub(pathlib.Path(args.from_streamhub))
    else:
        creds = {
            "sftp_host": os.environ.get("LYRICSTAGE_SFTP_HOST", ""),
            "sftp_user": os.environ.get("LYRICSTAGE_SFTP_USER", ""),
            "sftp_pass": os.environ.get("LYRICSTAGE_SFTP_PASS", ""),
            "db_host": os.environ.get("LYRICSTAGE_DB_HOST", "localhost"),
            "db_name": os.environ.get("LYRICSTAGE_DB_NAME", ""),
            "db_user": os.environ.get("LYRICSTAGE_DB_USER", ""),
            "db_pass": os.environ.get("LYRICSTAGE_DB_PASS", ""),
        }

    if not creds["sftp_host"] or not creds["sftp_user"] or not creds["sftp_pass"] or not creds["db_name"] or not creds["db_user"] or not creds["db_pass"]:
        print("ERROR: Missing SFTP/DB credentials. Set LYRICSTAGE_SFTP_HOST/USER/PASS and LYRICSTAGE_DB_NAME/USER/PASS or pass --from-streamhub.", file=sys.stderr)
        return 1

    local_settings_path = ROOT / "data" / "settings.json"
    local_settings = load_json_safe(local_settings_path)
    api_token = "" if args.rotate_token else str(local_settings.get("cloudDbToken") or "").strip()
    if len(api_token) < 32:
        api_token = "lsdb_" + secrets.token_hex(32)
    token_hash = hashlib.sha256(api_token.encode("utf-8")).hexdigest()

    config_php = (
        "<?php\n"
        "// Auto-generated by scripts/deploy-cloud.py — DO NOT COMMIT\n"
        "return [\n"
        "    'db' => [\n"
        f"        'host'    => {php_str(creds['db_host'])},\n"
        f"        'name'    => {php_str(creds['db_name'])},\n"
        f"        'user'    => {php_str(creds['db_user'])},\n"
        f"        'pass'    => {php_str(creds['db_pass'])},\n"
        "        'charset' => 'utf8mb4',\n"
        "    ],\n"
        f"    'tokenHash'     => {php_str(token_hash)},\n"
        f"    'ownerEmail'    => {php_str(os.environ.get('LYRICSTAGE_OWNER_EMAIL', 'minod9349@gmail.com'))},\n"
        "    'maxAudioBytes' => 80 * 1024 * 1024,\n"
        "    'maxCoverBytes' => 12 * 1024 * 1024,\n"
        "    'maxChunkBytes' => 8 * 1024 * 1024,\n"
        "];\n"
    )

    storage_ht = (
        "Options -Indexes\n"
        "<IfModule mod_authz_core.c>\n"
        "  Require all denied\n"
        "</IfModule>\n"
        "<IfModule !mod_authz_core.c>\n"
        "  Order allow,deny\n"
        "  Deny from all\n"
        "</IfModule>\n"
    )

    index_html = (
        "<!doctype html><meta charset=utf-8><title>LyricStage Cloud</title>"
        "<body style='font-family:system-ui;background:#120814;color:#ffe6f3;display:grid;place-items:center;height:100vh;margin:0'>"
        "<div style='text-align:center'><h1>LyricStage Private Sync</h1>"
        "<p style='opacity:.7'>Authenticated API endpoint active. Direct browsing disabled.</p></div></body>"
    )

    if args.dry_run:
        print(f"[dry-run] Would deploy to {creds['sftp_host']}:{args.remote_dir} -> {args.public_url}")
        print(f"[dry-run] tokenHash prefix: {token_hash[:12]}...")
        return 0

    print(f"Connecting via SFTP to {creds['sftp_host']} as {creds['sftp_user']}...")
    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(creds["sftp_host"], port=22, username=creds["sftp_user"], password=creds["sftp_pass"], timeout=20)
    try:
        sftp = ssh.open_sftp()
        rdir = args.remote_dir.rstrip("/")
        ensure_remote_dir(sftp, rdir)
        ensure_remote_dir(sftp, f"{rdir}/storage")
        ensure_remote_dir(sftp, f"{rdir}/storage/_tmp")

        sftp.put(str(CLOUD_DIR / "api.php"), f"{rdir}/api.php")
        sftp.put(str(CLOUD_DIR / ".htaccess"), f"{rdir}/.htaccess")
        with sftp.open(f"{rdir}/config.php", "w") as f:
            f.write(config_php)
        with sftp.open(f"{rdir}/storage/.htaccess", "w") as f:
            f.write(storage_ht)
        with sftp.open(f"{rdir}/index.html", "w") as f:
            f.write(index_html)
        try:
            sftp.chmod(f"{rdir}/config.php", 0o644)
            sftp.chmod(f"{rdir}/storage", 0o777)
            sftp.chmod(f"{rdir}/storage/_tmp", 0o777)
        except Exception:
            pass
        sftp.close()
        print(f"Uploaded api.php, .htaccess, config.php, index.html, storage/.htaccess to {rdir}")
    finally:
        ssh.close()

    # Persist endpoint URL & token into local gitignored settings.json (never logged!)
    for sp in [local_settings_path, DEFAULT_PORTABLE_SETTINGS]:
        if sp == DEFAULT_PORTABLE_SETTINGS and not sp.parent.exists():
            continue
        cur = load_json_safe(sp)
        cur["cloudDbEnabled"] = True
        cur["cloudDbUrl"] = args.public_url
        cur["cloudDbToken"] = api_token
        save_json_atomic(sp, cur)
        print(f"Updated local settings: {sp}")

    # Verify live HTTPS health & authenticated DB status (creates ls_* tables automatically!)
    with urllib.request.urlopen(
        urllib.request.Request(f"{args.public_url}?action=health", headers={"User-Agent": "LyricStage-Deploy/2.3"}),
        timeout=15,
    ) as resp:
        print("HEALTH:", resp.status, resp.read().decode("utf-8", errors="replace"))

    with urllib.request.urlopen(
        urllib.request.Request(
            f"{args.public_url}?action=status",
            headers={
                "User-Agent": "LyricStage-Deploy/2.3",
                "X-LyricStage-Token": api_token,
            },
        ),
        timeout=15,
    ) as resp:
        print("STATUS:", resp.status, resp.read().decode("utf-8", errors="replace"))

    # Confirm direct access to config.php is blocked (must be 403/404!)
    cfg_url = args.public_url.rsplit("/", 1)[0] + "/config.php"
    try:
        urllib.request.urlopen(urllib.request.Request(cfg_url, headers={"User-Agent": "LyricStage-Deploy/2.3"}), timeout=10)
        print("WARNING: config.php returned 200! Check .htaccess!", file=sys.stderr)
        return 2
    except urllib.error.HTTPError as he:
        print(f"SECURITY CHECK config.php -> HTTP {he.code} (blocked OK)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
