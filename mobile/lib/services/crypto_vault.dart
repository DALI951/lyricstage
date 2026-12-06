import 'dart:convert';
import 'dart:math';
import 'package:cryptography/cryptography.dart';

/// Byte-for-byte compatible with PC `server/lib/sync-service.js` (`ls-vault-v1`):
/// PBKDF2-HMAC-SHA256 (120,000 iters, 32-byte key) + AES-256-GCM (12-byte IV, 16-byte tag).
class CryptoVault {
  static const int defaultIterations = 120000;

  static List<int> _randomBytes(int length) {
    final rng = Random.secure();
    return List<int>.generate(length, (_) => rng.nextInt(256));
  }

  static Future<Map<String, dynamic>> encryptEnvelope(
    Map<String, dynamic> payload,
    String passphrase,
  ) async {
    if (passphrase.length < 4) {
      throw ArgumentError('Passphrase must be at least 4 characters.');
    }
    final salt = _randomBytes(16);
    final iv = _randomBytes(12);
    final pbkdf2 = Pbkdf2(
      macAlgorithm: Hmac.sha256(),
      iterations: defaultIterations,
      bits: 256,
    );
    final secretKey = await pbkdf2.deriveKeyFromPassword(
      password: passphrase,
      nonce: salt,
    );
    final aes = AesGcm.with256bits();
    final box = await aes.encrypt(
      utf8.encode(jsonEncode(payload)),
      secretKey: secretKey,
      nonce: iv,
    );
    return {
      'app': 'LyricStage',
      'format': 'ls-vault-v1',
      'kdf': 'pbkdf2-sha256',
      'iterations': defaultIterations,
      'cipher': 'aes-256-gcm',
      'saltB64': base64Encode(salt),
      'ivB64': base64Encode(iv),
      'tagB64': base64Encode(box.mac.bytes),
      'dataB64': base64Encode(box.cipherText),
      'updatedAt': DateTime.now().millisecondsSinceEpoch,
    };
  }

  static Future<Map<String, dynamic>> decryptEnvelope(
    Map<String, dynamic> envelope,
    String passphrase,
  ) async {
    if (envelope['format'] != 'ls-vault-v1') {
      throw FormatException('Unsupported encrypted vault format.');
    }
    final iters = (envelope['iterations'] is num)
        ? (envelope['iterations'] as num).toInt()
        : defaultIterations;
    final salt = base64Decode(envelope['saltB64'].toString());
    final iv = base64Decode(envelope['ivB64'].toString());
    final tag = base64Decode(envelope['tagB64'].toString());
    final cipherText = base64Decode(envelope['dataB64'].toString());

    final pbkdf2 = Pbkdf2(
      macAlgorithm: Hmac.sha256(),
      iterations: iters,
      bits: 256,
    );
    final secretKey = await pbkdf2.deriveKeyFromPassword(
      password: passphrase,
      nonce: salt,
    );
    final aes = AesGcm.with256bits();
    try {
      final clear = await aes.decrypt(
        SecretBox(cipherText, nonce: iv, mac: Mac(tag)),
        secretKey: secretKey,
      );
      return Map<String, dynamic>.from(jsonDecode(utf8.decode(clear)) as Map);
    } catch (_) {
      throw Exception('Wrong passphrase or corrupted encrypted vault.');
    }
  }
}
