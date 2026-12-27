LyricStage — offline edition
============================
A single-user LyricStage build: karaoke / lyric studio for Suno, YouTube and local audio.
No account, no cloud, no Google Drive, no GitHub sync. The only thing it asks you for is a
Gemini API key. Everything else stays on your own devices.

1) WINDOWS
   - LyricStage-Setup-<version>.exe  -> normal installer (Start menu + desktop shortcut)
   - LyricStage-Portable-<version>.exe -> no install, no admin rights, just run it
   - First launch asks for ONE thing: your Gemini API key.
     Free key: https://aistudio.google.com/apikey  (it starts with AIza...)
     Paste it, hit "Save & Start". You can change it later in Settings.
   - Library, lyrics, cue points, EQ and imported MP3s live in:
     %APPDATA%\LyricStage\data
     Back that folder up, or use Settings -> Export JSON.

2) ANDROID
   - lyricstage-android-<version>.apk -> copy to the phone and open it
     ("Install unknown apps" must be allowed for your file manager).
   - On first run tap "Skip for now" if you don't want to pair with the PC, then add the
     Gemini key inside the app (Sync tab). Pairing over Wi-Fi with the PC is optional and
     still works if both are on the same network.

3) BROWSER EXTENSION (YouTube / Suno "Send to LyricStage" button)
   - Unzip lyricstage-extension.zip to a folder you keep.
   - Chrome / Edge / Brave -> chrome://extensions (or edge://extensions)
   - Enable "Developer mode" (top right) -> "Load unpacked" -> pick that folder.
   - LyricStage must be running on the same PC; the extension only talks to
     http://127.0.0.1:4785

4) WHAT IT DOES
   - Import from Suno, YouTube or local files
   - Word-by-word karaoke timing, AI lyric cleanup / moods / translation (your key)
   - Variable-tempo lyric tracking & classic 5-line sheet music staff notation view
   - Vocal remover, 5-band EQ, reverb, pitch shift, A/B loop practice
   - Lyric posters, MP3 export to Music\LyricStage, playlists, queue

5) GOOD TO KNOW
   - No cloud sync: the library lives on the machine it was created on.
   - Windows may warn "unknown publisher" because the exe is not code-signed.
     Click "More info" -> "Run anyway".
   - Importing from YouTube/Suno is for personal use of content you have the right to use.
