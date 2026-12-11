; LyricStage custom NSIS installer hooks (electron-builder include)
; Goals: detect existing install and remove old version cleanly (keep user data),
; add LyricStage + bundled tools to PATH. User data is in %APPDATA%\LyricStage (kept).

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
  ; Add install dir to user PATH so LyricStage.exe can be launched from terminal
  Push "$INSTDIR"
  Call AddToUserPath

  ; Ensure ffmpeg is available (bundled). We do NOT overwrite an existing system ffmpeg.
  CreateDirectory "$INSTDIR\bin"
  nsExec::ExecToStack 'where.exe ffmpeg.exe'
  Pop $0
  Pop $1
  StrCmp $0 "0" ffmpeg_sys
  ; no system ffmpeg found - install bundled shim
  IfFileExists "$INSTDIR\resources\app.asar.unpacked\node_modules\ffmpeg-static\ffmpeg.exe" 0 +3
    CopyFiles /SILENT "$INSTDIR\resources\app.asar.unpacked\node_modules\ffmpeg-static\ffmpeg.exe" "$INSTDIR\bin\ffmpeg.exe"
    Goto ffmpeg_done
  IfFileExists "$INSTDIR\resources\node_modules\ffmpeg-static\ffmpeg.exe" 0 ffmpeg_done
    CopyFiles /SILENT "$INSTDIR\resources\node_modules\ffmpeg-static\ffmpeg.exe" "$INSTDIR\bin\ffmpeg.exe"
  Goto ffmpeg_done
  ffmpeg_sys:
    DetailPrint "ffmpeg already present on system - keeping existing install."
  ffmpeg_done:

  ; Install yt-dlp if missing (needed for YouTube import). Do NOT delete existing yt-dlp installs.
  Call EnsureYtDlp

  ; Add $INSTDIR\bin to user PATH
  Push "$INSTDIR\bin"
  Call AddToUserPath

  ; Add common tool locations to user PATH (non-destructive)
  Push "$LOCALAPPDATA\Microsoft\WinGet\Links"
  Call AddToUserPath

  DetailPrint "LyricStage installed. User data/library preserved at %APPDATA%\LyricStage\data."
!macroend

!macro customUnInstall
  ; Remove only PATH entries we added; NEVER delete user data, yt-dlp, ffmpeg, or %APPDATA%\LyricStage\data
  Push "$INSTDIR"
  Call un.RemoveFromUserPath
  Push "$INSTDIR\bin"
  Call un.RemoveFromUserPath
  DetailPrint "LyricStage program removed. Your library/data were kept in %APPDATA%\LyricStage."
!macroend

; --- helper functions ---

!ifndef LS_AddToUserPath_Included
!define LS_AddToUserPath_Included

Function AddToUserPath
  Exch $0
  Push $1
  Push $2
  Push $3
  ReadRegStr $1 HKCU "Environment" "Path"
  ; already present?
  Push "$1;"
  Push "$0;"
  Call StrStr
  Pop $2
  StrCmp $2 "" 0 done
  Push "$1;"
  Push "$0\;"
  Call StrStr
  Pop $2
  StrCmp $2 "" 0 done
  StrCmp $1 "" 0 +3
    StrCpy $1 "$0"
    Goto write
  StrCpy $1 "$1;$0"
  write:
    WriteRegExpandStr HKCU "Environment" "Path" "$1"
    SendMessage 0xFFFF 0x001A 0 "STR:Environment" /TIMEOUT=5000
  done:
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

Function un.RemoveFromUserPath
  Exch $0
  Push $1
  Push $2
  Push $3
  Push $4
  ReadRegStr $1 HKCU "Environment" "Path"
  StrCpy $2 $1 1 -1
  StrCmp $2 ";" +2
    StrCpy $1 "$1;"
  Push $1
  Push "$0;"
  Push ""
  Call un.StrRep
  Pop $3
  Push $3
  Push "$0\;"
  Push ""
  Call un.StrRep
  Pop $3
  StrCpy $2 $3 1 -1
  StrCmp $2 ";" 0 +2
    StrCpy $3 $3 -1
  WriteRegExpandStr HKCU "Environment" "Path" "$3"
  SendMessage 0xFFFF 0x001A 0 "STR:Environment" /TIMEOUT=5000
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; StrStr (haystack, needle) -> result or empty
Function StrStr
  Exch $R1 ; needle
  Exch
  Exch $R2 ; haystack
  Push $R3
  Push $R4
  Push $R5
  StrLen $R3 $R1
  StrCpy $R4 0
  loop:
    StrCpy $R5 $R2 $R3 $R4
    StrCmp $R5 $R1 done
    StrCmp $R5 "" done
    IntOp $R4 $R4 + 1
    Goto loop
  done:
  StrCpy $R1 $R2 "" $R4
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Exch $R1
FunctionEnd

Function StrRep
  Exch $R4 ; replacement
  Exch
  Exch $R3 ; needle
  Exch 2
  Exch $R1 ; haystack
  Push $R2
  Push $R5
  Push $R6
  Push $R7
  Push $R8
  StrCpy $R2 ""
  StrLen $R5 $R3
  StrCmp $R5 0 done
  StrCpy $R7 0
  loop:
    StrCpy $R6 $R1 $R5 $R7
    StrCmp $R6 "" done
    StrCmp $R6 $R3 0 +5
      StrCpy $R2 "$R2$R4"
      IntOp $R7 $R7 + $R5
      Goto loop
    StrCpy $R8 $R1 1 $R7
    StrCpy $R2 "$R2$R8"
    IntOp $R7 $R7 + 1
    Goto loop
  done:
  StrCpy $R1 "$R2$R1" "" $R7
  Pop $R8
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R2
  Pop $R4
  Pop $R3
  Exch $R1
FunctionEnd

Function un.StrRep
  Exch $R4 ; replacement
  Exch
  Exch $R3 ; needle
  Exch 2
  Exch $R1 ; haystack
  Push $R2
  Push $R5
  Push $R6
  Push $R7
  Push $R8
  StrCpy $R2 ""
  StrLen $R5 $R3
  StrCmp $R5 0 done
  StrCpy $R7 0
  loop:
    StrCpy $R6 $R1 $R5 $R7
    StrCmp $R6 "" done
    StrCmp $R6 $R3 0 +5
      StrCpy $R2 "$R2$R4"
      IntOp $R7 $R7 + $R5
      Goto loop
    StrCpy $R8 $R1 1 $R7
    StrCpy $R2 "$R2$R8"
    IntOp $R7 $R7 + 1
    Goto loop
  done:
  StrCpy $R1 "$R2$R1" "" $R7
  Pop $R8
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R2
  Pop $R4
  Pop $R3
  Exch $R1
FunctionEnd

Function EnsureYtDlp
  ; Skip if yt-dlp already exists (do not touch existing installs)
  IfFileExists "$INSTDIR\bin\yt-dlp.exe" yt_exists
  nsExec::ExecToStack 'where.exe yt-dlp.exe'
  Pop $0
  Pop $1
  StrCmp $0 "0" yt_exists 0
  nsExec::ExecToStack 'where.exe yt-dlp'
  Pop $0
  Pop $1
  StrCmp $0 "0" yt_exists 0

  ; Not found - ask user before installing (never install silently when already present)
  MessageBox MB_YESNO|MB_ICONQUESTION "LyricStage needs yt-dlp for YouTube import.$\n$\nyt-dlp was NOT found on this PC.$\n$\nDownload and install yt-dlp now? (recommended)$\nChoose No to skip (you can install it later).$\n$\nIf yt-dlp is already installed in a custom location, choose No." /SD IDNO IDNO yt_skip
  DetailPrint "Downloading yt-dlp.exe (user approved)..."
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri ''https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'' -OutFile ''$INSTDIR\bin\yt-dlp.exe'' -UseBasicParsing; exit 0 } catch { exit 1 }"'
  Pop $0
  StrCmp $0 "0" yt_done yt_dl_fail
  yt_dl_fail:
    DetailPrint "yt-dlp download failed (offline/blocked). Install later: pip install -U yt-dlp or place yt-dlp.exe in $INSTDIR\bin"
    Goto done
  yt_exists:
    DetailPrint "yt-dlp already present - skipping (not reinstalled)."
    Goto done
  yt_done:
    DetailPrint "yt-dlp installed to $INSTDIR\bin\yt-dlp.exe"
    Goto done
  yt_skip:
    DetailPrint "yt-dlp install skipped by user."
  done:
FunctionEnd

!endif
