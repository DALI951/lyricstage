import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:lyricstage_mobile/models/song.dart';
import 'package:lyricstage_mobile/services/crypto_vault.dart';
import 'package:lyricstage_mobile/services/library_repo.dart';
import 'package:lyricstage_mobile/services/media_importer.dart';

void main() {
  test('CryptoVault AES-256-GCM round-trip and wrong passphrase rejection',
      () async {
    final env = await CryptoVault.encryptEnvelope(
      {'apiKey': 'sample-key-xyz', 'model': 'gemini-3.5-flash-lite'},
      'pass-2026',
    );
    expect(env['format'], 'ls-vault-v1');
    final dec = await CryptoVault.decryptEnvelope(env, 'pass-2026');
    expect(dec['apiKey'], 'sample-key-xyz');
    expect(
      () => CryptoVault.decryptEnvelope(env, 'bad-pass'),
      throwsException,
    );
  });

  test('LibraryRepository merges bidirectionally & preserves treated cues',
      () async {
    final tmp = await Directory.systemTemp.createTemp('ls_mob_test_');
    try {
      final repo = LibraryRepository();
      await repo.init(customRootDir: tmp);
      final now = DateTime.now().millisecondsSinceEpoch;
      await repo.upsertSong(
        SongRecord(
          id: 'suno_a',
          source: 'suno',
          externalId: '22222222-2222-2222-2222-222222222222',
          title: 'Pink Static',
          timingSource: 'ai-word',
          cues: const [
            LyricCue(id: 0, text: 'Hello glow', startMs: 1000, endMs: 3000),
          ],
          playCount: 1,
          createdAt: now,
          updatedAt: now,
        ),
        triggerSync: false,
      );
      await repo.upsertSong(
        SongRecord(
          id: 'yt_del',
          source: 'youtube',
          externalId: 'bbbbbbbbbbb',
          youtubeId: 'bbbbbbbbbbb',
          title: 'Remove Me',
          createdAt: now,
          updatedAt: now,
        ),
        triggerSync: false,
      );

      final res = await repo.mergeRemoteSnapshot({
        'songs': [
          {
            'id': 'suno_dup_pc',
            'source': 'suno',
            'externalId': '22222222-2222-2222-2222-222222222222',
            'title': 'Pink Static',
            'favorite': true,
            'playCount': 4,
            'timingSource': 'bpm',
            'cues': [
              {'id': 0, 'text': 'Raw bpm', 'startMs': 0, 'endMs': 2000},
            ],
            'updatedAt': now + 50000,
          },
          {
            'id': 'yt_daarui',
            'source': 'youtube',
            'externalId': '6COk1VYyIlY',
            'youtubeId': '6COk1VYyIlY',
            'title': 'Daarui - Thorfinn',
            'timingSource': 'yt-cc',
            'cues': [
              {
                'id': 0,
                'text': 'Larguei minha Alma',
                'startMs': 86100,
                'endMs': 90800,
              },
            ],
            'updatedAt': now + 50000,
          },
        ],
        'deletedSongs': {'yt_del': now + 50000},
      });

      expect(res.added, 1);
      expect(res.deleted, 1);
      expect(repo.songs.length, 2);
      final pink = repo.getById('suno_a')!;
      expect(pink.favorite, true);
      expect(pink.playCount, 4);
      expect(pink.timingSource, 'ai-word');
      expect(pink.cues.first.text, 'Hello glow');
    } finally {
      await tmp.delete(recursive: true);
    }
  });

  test('YouTube ID extractor handles watch, youtu.be, and shorts', () {
    expect(
      extractYouTubeId('https://www.youtube.com/watch?v=6COk1VYyIlY'),
      '6COk1VYyIlY',
    );
    expect(extractYouTubeId('https://youtu.be/6COk1VYyIlY'), '6COk1VYyIlY');
    expect(
      extractYouTubeId('https://www.youtube.com/shorts/6COk1VYyIlY'),
      '6COk1VYyIlY',
    );
  });
}
