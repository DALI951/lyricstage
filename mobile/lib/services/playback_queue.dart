import 'dart:math';

/// Pure, plugin-free playback queue.
///
/// The library list (`LibraryRepository.songs`) is sorted by `updatedAt`, so
/// deriving "next" from its indexes made playback ping-pong between two tracks
/// whenever a play was recorded. This queue is a snapshot of ids: re-sorting the
/// library can never move the cursor.
class PlaybackQueue {
  List<String> _ids;
  int _index;

  PlaybackQueue({List<String>? ids, int index = -1})
      : _ids = List<String>.from(ids ?? const <String>[]),
        _index = index;

  List<String> get ids => List.unmodifiable(_ids);
  int get index => _index;
  int get length => _ids.length;
  bool get isEmpty => _ids.isEmpty;

  String? get currentId =>
      (_index >= 0 && _index < _ids.length) ? _ids[_index] : null;

  /// Replaces the queue. `shuffle` shuffles a copy; `startId` positions the
  /// cursor on an existing entry.
  void replace(
    Iterable<String> ids, {
    String? startId,
    bool shuffle = false,
    Random? random,
  }) {
    _ids = ids.toList();
    if (shuffle && _ids.length > 1) _ids.shuffle(random ?? Random());
    _index = startId == null ? -1 : _ids.indexOf(startId);
  }

  /// Points the cursor at [id]. When [id] is not queued (first play, playlist
  /// change, deleted song...), the queue is rebuilt from [libraryIds].
  int syncTo(
    String? id,
    Iterable<String> libraryIds, {
    bool shuffle = false,
    Random? random,
  }) {
    if (id == null) return -1;
    final i = _ids.indexOf(id);
    if (i >= 0) {
      _index = i;
      return i;
    }
    replace(libraryIds, startId: id, shuffle: shuffle, random: random);
    return _index;
  }

  String? nextId({bool repeatAll = false}) {
    if (_index >= 0 && _index < _ids.length - 1) return _ids[_index + 1];
    if (repeatAll && _ids.isNotEmpty) return _ids.first;
    return null;
  }

  String? previousId({bool repeatAll = false}) {
    if (_index > 0) return _ids[_index - 1];
    if (repeatAll && _ids.length > 1) return _ids.last;
    return null;
  }

  /// A random queued id other than the current one (shuffle mode).
  String? randomOtherId({Random? random}) {
    if (_ids.length < 2) return null;
    final cur = currentId;
    final pool = _ids.where((id) => id != cur).toList();
    if (pool.isEmpty) return null;
    return pool[(random ?? Random()).nextInt(pool.length)];
  }

  void remove(String id) {
    _ids.remove(id);
    if (_index >= _ids.length) _index = _ids.length - 1;
  }

  void clear() {
    _ids = [];
    _index = -1;
  }
}
