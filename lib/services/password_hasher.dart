import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:crypto/crypto.dart';

/// Cryptographic password hashing helper using per-user random salt and
/// PBKDF2-HMAC-SHA256 so plaintext passwords are never stored.
class PasswordHasher {
  static const int _saltBytes = 16;
  static const int _keyBytes = 32;
  static const int _iterations = 10000;

  static ({String saltBase64, String hashBase64}) hashPassword(
    String password, {
    int iterations = _iterations,
  }) {
    final rng = Random.secure();
    final salt = Uint8List(_saltBytes);
    for (var i = 0; i < _saltBytes; i++) {
      salt[i] = rng.nextInt(256);
    }
    final derived = _pbkdf2HmacSha256(
      utf8.encode(password),
      salt,
      iterations,
      _keyBytes,
    );
    return (
      saltBase64: base64Encode(salt),
      hashBase64: base64Encode(derived),
    );
  }

  static bool verifyPassword({
    required String password,
    required String saltBase64,
    required String expectedHashBase64,
    int iterations = _iterations,
  }) {
    try {
      final salt = base64Decode(saltBase64);
      final expected = base64Decode(expectedHashBase64);
      final actual = _pbkdf2HmacSha256(
        utf8.encode(password),
        salt,
        iterations,
        expected.length,
      );
      return _constantTimeEquals(actual, expected);
    } catch (_) {
      return false;
    }
  }

  static Uint8List _pbkdf2HmacSha256(
    List<int> passwordBytes,
    List<int> salt,
    int iterations,
    int length,
  ) {
    final hmac = Hmac(sha256, passwordBytes);
    const hashLen = 32;
    final blocks = (length + hashLen - 1) ~/ hashLen;
    final out = Uint8List(blocks * hashLen);

    for (var blockIndex = 1; blockIndex <= blocks; blockIndex++) {
      final blockInput = Uint8List(salt.length + 4);
      blockInput.setRange(0, salt.length, salt);
      blockInput[salt.length] = (blockIndex >> 24) & 0xff;
      blockInput[salt.length + 1] = (blockIndex >> 16) & 0xff;
      blockInput[salt.length + 2] = (blockIndex >> 8) & 0xff;
      blockInput[salt.length + 3] = blockIndex & 0xff;

      var u = Uint8List.fromList(hmac.convert(blockInput).bytes);
      final t = Uint8List.fromList(u);

      for (var i = 1; i < iterations; i++) {
        u = Uint8List.fromList(hmac.convert(u).bytes);
        for (var j = 0; j < hashLen; j++) {
          t[j] ^= u[j];
        }
      }

      out.setRange((blockIndex - 1) * hashLen, blockIndex * hashLen, t);
    }

    return Uint8List.sublistView(out, 0, length);
  }

  static bool _constantTimeEquals(List<int> a, List<int> b) {
    if (a.length != b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a[i] ^ b[i];
    }
    return diff == 0;
  }
}
