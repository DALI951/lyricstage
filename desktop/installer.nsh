; LyricStage custom NSIS installer hooks (electron-builder include)
; - Detect existing install and remove old version cleanly (keeps user data in %APPDATA%\LyricStage)
; - Add install dir to user PATH (best-effort). No-op if already present.
; - Do NOT touch unrelated tools (yt-dlp, ffmpeg installs elsewhere) and do NOT delete user data.

!macro customInit
  ; If an existing install is present, uninstall it silently before installing the new version.
  ; User data lives in %APPDATA%\LyricStage (app.getPath userData), NOT in $INSTDIR, so it is preserved.
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
  StrCmp $0 "" done_uninstall
  DetailPrint "Existing LyricStage installation detected. Removing old version (keeping your library/data)..."
  ; Quit running instance if any
  nsExec::ExecToLog 'taskkill /F /IM "LyricStage.exe" /T'
  Sleep 800
  ; Run uninstaller silently; it removes $INSTDIR only (not user data)
  ClearErrors
  ExecWait '$0 /S _?=$INSTDIR'
  IfErrors 0 +2
    DetailPrint "Silent uninstall did not complete cleanly; continuing with overwrite install."
  done_uninstall:
!macroend

!macro customInstall
  ; Add install dir to user PATH (idempotent, user-level). Keeps existing PATH entries.
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$$p=[Environment]::GetEnvironmentVariable(''Path'',''User''); $$d=''$INSTDIR''; if([string]::IsNullOrEmpty($$p)){ [Environment]::SetEnvironmentVariable(''Path'',$$d,''User'') } elseif($$p -notlike ''*''+$$d+''*''){ [Environment]::SetEnvironmentVariable(''Path'',($$p.TrimEnd('';'')+'';''+$$d),''User'') }"'
  ; Also add bin dir for bundled ffmpeg shim
  CreateDirectory "$INSTDIR\bin"
  IfFileExists "$INSTDIR\resources\app.asar.unpacked\node_modules\ffmpeg-static\ffmpeg.exe" 0 +3
    CopyFiles /SILENT "$INSTDIR\resources\app.asar.unpacked\node_modules\ffmpeg-static\ffmpeg.exe" "$INSTDIR\bin\ffmpeg.exe"
    Goto ffmpeg_done
  IfFileExists "$INSTDIR\resources\node_modules\ffmpeg-static\ffmpeg.exe" 0 ffmpeg_done
    CopyFiles /SILENT "$INSTDIR\resources\node_modules\ffmpeg-static\ffmpeg.exe" "$INSTDIR\bin\ffmpeg.exe"
  ffmpeg_done:
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$$p=[Environment]::GetEnvironmentVariable(''Path'',''User''); $$d=''$INSTDIR\bin''; if([string]::IsNullOrEmpty($$p)){ [Environment]::SetEnvironmentVariable(''Path'',$$d,''User'') } elseif($$p -notlike ''*''+$$d+''*''){ [Environment]::SetEnvironmentVariable(''Path'',($$p.TrimEnd('';'')+'';''+$$d),''User'') }"'

  ; yt-dlp: do NOT reinstall if already present. Ask only if missing.
  IfFileExists "$INSTDIR\bin\yt-dlp.exe" yt_done
  nsExec::ExecToStack 'where.exe yt-dlp.exe'
  Pop $0
  Pop $1
  StrCmp $0 "0" yt_present 0
  nsExec::ExecToStack 'where.exe yt-dlp'
  Pop $0
  Pop $1
  StrCmp $0 "0" yt_present 0
  MessageBox MB_YESNO|MB_ICONQUESTION "LyricStage needs yt-dlp for YouTube import.$\n$\nyt-dlp was NOT found on this PC.$\n$\nDownload and install yt-dlp now? (recommended)$\nChoose No to skip (install later).$\n$\nIf yt-dlp is already installed in a custom location, choose No." /SD IDNO IDNO yt_skip
  DetailPrint "Downloading yt-dlp.exe (user approved)..."
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri ''https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'' -OutFile ''$INSTDIR\bin\yt-dlp.exe'' -UseBasicParsing; exit 0 } catch { exit 1 }"'
  Pop $0
  StrCmp $0 "0" yt_done yt_fail
  yt_fail:
    DetailPrint "yt-dlp download failed (offline/blocked). Install later with: pip install -U yt-dlp"
    Goto yt_done
  yt_present:
    DetailPrint "yt-dlp already present - skipping (not reinstalled)."
    Goto yt_done
  yt_skip:
    DetailPrint "yt-dlp install skipped by user."
  yt_done:

  DetailPrint "LyricStage installed. User data/library preserved at %APPDATA%\LyricStage\data."
!macroend

!macro customUnInstall
  ; Remove only LyricStage PATH entries we added; NEVER delete user data or unrelated tools.
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$$p=[Environment]::GetEnvironmentVariable(''Path'',''User''); if($$p){ $$parts=$$p.Split('';'') | Where-Object { $$_ -and $$_ -ne ''$INSTDIR'' -and $$_ -ne ''$INSTDIR\bin'' }; [Environment]::SetEnvironmentVariable(''Path'',($$parts -join '';''),''User'') }"'
  DetailPrint "LyricStage program removed. Your library/data were kept in %APPDATA%\LyricStage."
!macroend
