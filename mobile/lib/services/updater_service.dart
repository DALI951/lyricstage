import 'dart:convert';
import 'package:http/http.dart' as http;

class AppUpdateInfo {
  final String currentVersion;
  final String latestTag;
  final bool hasUpdate;
  final String apkUrl;
  final String releaseUrl;

  const AppUpdateInfo({
    required this.currentVersion,
    required this.latestTag,
    required this.hasUpdate,
    required this.apkUrl,
    required this.releaseUrl,
  });
}

class UpdaterService {
  static const String currentVersion = '2.1.0';
  static const String githubRepo = 'DALI951/lyricstage';

  static int _compareSemver(String a, String b) {
    List<int> parse(String s) => s
        .replaceFirst(RegExp(r'^v', caseSensitive: false), '')
        .split(RegExp(r'[-+]'))
        .first
        .split('.')
        .map((n) => int.tryParse(n) ?? 0)
        .toList();
    final pa = parse(a);
    final pb = parse(b);
    final len = pa.length > pb.length ? pa.length : pb.length;
    for (var i = 0; i < len; i++) {
      final d = (i < pa.length ? pa[i] : 0) - (i < pb.length ? pb[i] : 0);
      if (d != 0) return d;
    }
    return 0;
  }

  static Future<AppUpdateInfo> checkLatest() async {
    final res = await http
        .get(
          Uri.parse('https://api.github.com/repos/$githubRepo/releases/latest'),
          headers: {
            'Accept': 'application/vnd.github+json',
            'User-Agent': 'LyricStage-Android/$currentVersion',
          },
        )
        .timeout(const Duration(seconds: 10));
    if (res.statusCode != 200) {
      throw Exception('GitHub returned HTTP ${res.statusCode}');
    }
    final j = jsonDecode(res.body) as Map<String, dynamic>;
    final tag = (j['tag_name'] ?? 'v$currentVersion').toString();
    final assets = (j['assets'] as List?) ?? const [];
    String apkUrl = '';
    for (final a in assets) {
      if (a is Map && (a['name'] ?? '').toString().toLowerCase().endsWith('.apk')) {
        apkUrl = (a['browser_download_url'] ?? '').toString();
        break;
      }
    }
    return AppUpdateInfo(
      currentVersion: currentVersion,
      latestTag: tag,
      hasUpdate: _compareSemver(tag, currentVersion) > 0,
      apkUrl: apkUrl,
      releaseUrl: (j['html_url'] ?? 'https://github.com/$githubRepo/releases')
          .toString(),
    );
  }
}
