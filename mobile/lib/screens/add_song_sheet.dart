import 'dart:io';
import 'package:flutter/material.dart';
import '../models/song.dart';
import '../services/library_repo.dart';
import '../services/media_importer.dart';
import '../services/phone_media_bridge.dart';
import '../services/sync_manager.dart';

class AddSongSheet extends StatefulWidget {
  final LibraryRepository repo;
  final SyncManager sync;
  final void Function(SongRecord song) onImported;

  const AddSongSheet({
    super.key,
    required this.repo,
    required this.sync,
    required this.onImported,
  });

  @override
  State<AddSongSheet> createState() => _AddSongSheetState();
}

class _AddSongSheetState extends State<AddSongSheet> {
  int _tab = 0; // 0 = Suno, 1 = YouTube, 2 = Local MP3
  final _sunoUrlCtrl = TextEditingController();
  final _sunoLyricsCtrl = TextEditingController();
  final _ytUrlCtrl = TextEditingController();
  final _localTitleCtrl = TextEditingController();
  final _localArtistCtrl = TextEditingController();
  final _localLyricsCtrl = TextEditingController();

  bool _autoSync = true;
  bool _ytImportCaptions = true;
  bool _ytDownloadMusic = true;
  File? _pickedFile;
  String _pickedName = '';
  bool _busy = false;
  String _progress = '';
  String? _error;

  @override
  void dispose() {
    _sunoUrlCtrl.dispose();
    _sunoLyricsCtrl.dispose();
    _ytUrlCtrl.dispose();
    _localTitleCtrl.dispose();
    _localArtistCtrl.dispose();
    _localLyricsCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickAudio() async {
    final picked = await PhoneMediaBridge.pickSingleAudioFile();
    if (picked != null && mounted) {
      setState(() {
        _pickedFile = picked.file;
        _pickedName = picked.name;
        if (_localTitleCtrl.text.trim().isEmpty) {
          _localTitleCtrl.text =
              _pickedName.replaceAll(RegExp(r'\.[^.]+$'), '');
        }
      });
    }
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
      _progress = 'Starting…';
    });
    try {
      SongRecord song;
      if (_tab == 0) {
        song = await MediaImporter.importSunoUrl(
          url: _sunoUrlCtrl.text,
          repo: widget.repo,
          apiKey: widget.sync.geminiApiKey,
          model: widget.sync.geminiModel,
          overrideLyrics: _sunoLyricsCtrl.text,
          autoSync: _autoSync,
          fetchFromCloud: widget.sync.tryDownloadAudioFromCloudOrDrive,
          onProgress: (m) => mounted ? setState(() => _progress = m) : null,
        );
      } else if (_tab == 1) {
        song = await MediaImporter.importYouTubeUrl(
          url: _ytUrlCtrl.text,
          repo: widget.repo,
          skipCaptions: !_ytImportCaptions,
          downloadAudioToMusic: _ytDownloadMusic,
          apiKey: widget.sync.geminiApiKey,
          model: widget.sync.geminiModel,
          autoSyncIfNoCaptions: _autoSync,
          fetchFromCloud: widget.sync.tryDownloadAudioFromCloudOrDrive,
          onProgress: (m) => mounted ? setState(() => _progress = m) : null,
        );
      } else {
        if (_pickedFile == null) {
          throw Exception('Pick an MP3/M4A/WAV audio file first.');
        }
        song = await MediaImporter.importLocalAudioFile(
          file: _pickedFile!,
          displayName: _pickedName,
          repo: widget.repo,
          title: _localTitleCtrl.text,
          artist: _localArtistCtrl.text,
          rawLyrics: _localLyricsCtrl.text,
          apiKey: widget.sync.geminiApiKey,
          model: widget.sync.geminiModel,
          autoSync: _autoSync,
          onProgress: (m) => mounted ? setState(() => _progress = m) : null,
        );
      }
      widget.onImported(song);
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 16, 20, bottom + 20),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Add Song on Phone',
              style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            const Text(
              'Saves downloaded audio to Music/LyricStage/ & syncs MP3s to your Cloud DB.',
              style: TextStyle(fontSize: 12, color: Color(0xAAFFE0F0)),
            ),
            const SizedBox(height: 14),
            SegmentedButton<int>(
              segments: const [
                ButtonSegment(value: 0, label: Text('Suno')),
                ButtonSegment(value: 1, label: Text('YouTube')),
                ButtonSegment(value: 2, label: Text('MP3 File')),
              ],
              selected: {_tab},
              onSelectionChanged: (s) => setState(() {
                _tab = s.first;
                _error = null;
              }),
            ),
            const SizedBox(height: 14),
            if (_tab == 0) ...[
              TextField(
                controller: _sunoUrlCtrl,
                decoration: const InputDecoration(
                  labelText: 'Suno Song Link',
                  hintText: 'https://suno.com/song/...',
                ),
                keyboardType: TextInputType.url,
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _sunoLyricsCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Optional Lyrics Override',
                  hintText: 'Leave blank to auto-extract from Suno',
                ),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _autoSync,
                onChanged: (v) => setState(() => _autoSync = v),
                title: const Text('Auto-download MP3 & AI-sync vocals'),
                subtitle: Text(
                  widget.sync.hasApiKey
                      ? 'Uses Gemini key synced from PC (runs once)'
                      : 'Pair with PC to sync Gemini key for AI sync',
                  style: const TextStyle(fontSize: 11.5),
                ),
              ),
            ] else if (_tab == 1) ...[
              TextField(
                controller: _ytUrlCtrl,
                decoration: const InputDecoration(
                  labelText: 'YouTube Video URL',
                  hintText: 'https://www.youtube.com/watch?v=...',
                ),
                keyboardType: TextInputType.url,
              ),
              const SizedBox(height: 8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _ytDownloadMusic,
                onChanged: (v) => setState(() => _ytDownloadMusic = v),
                title: const Text('Save audio-only + cover photo'),
                subtitle: const Text(
                  'Installs M4A audio to Music/LyricStage/ for offline & screen-off playback (zero video, never pushed to Git).',
                  style: TextStyle(fontSize: 11.5),
                ),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _ytImportCaptions,
                onChanged: (v) => setState(() => _ytImportCaptions = v),
                title: const Text('Import native YouTube subtitles first'),
                subtitle: const Text(
                  'Uses YouTube captions first (AI scans audio only if none exist). Video stays subtitle-free.',
                  style: TextStyle(fontSize: 11.5),
                ),
              ),
            ] else ...[
              OutlinedButton.icon(
                onPressed: _busy ? null : _pickAudio,
                icon: const Icon(Icons.audio_file),
                label: Text(_pickedName.isEmpty
                    ? 'Choose MP3 / M4A / WAV / FLAC'
                    : _pickedName),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _localTitleCtrl,
                decoration: const InputDecoration(labelText: 'Song Title'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _localArtistCtrl,
                decoration: const InputDecoration(labelText: 'Artist'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _localLyricsCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Lyrics (optional — AI transcribes if blank)',
                ),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _autoSync,
                onChanged: (v) => setState(() => _autoSync = v),
                title: const Text('Treat & sync vocals with Gemini AI once'),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(_error!, style: const TextStyle(color: Color(0xFFFCA5A5))),
            ],
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: _busy ? null : _submit,
              icon: _busy
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.add_circle_outline),
              label: Text(_busy ? _progress : 'Import & Save'),
              style: FilledButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
