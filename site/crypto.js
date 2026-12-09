/**
 * Pure-JS RFC 8439 ChaCha20 + SHA-256 + HMAC-SHA256 + PBKDF2-HMAC-SHA256.
 * Works identically across HTTPS, localhost, file://, and mobile WeChat WebView
 * without depending on crypto.subtle or any external library.
 */
(function (global) {
  "use strict";

  var SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  var CHACHA_CONST = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574];

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function rotl(x, n) {
    return (x << n) | (x >>> (32 - n));
  }

  function sha256(bytes) {
    var len = bytes.length;
    var bitLenHi = Math.floor((len * 8) / 0x100000000);
    var bitLenLo = (len * 8) >>> 0;
    var paddedLen = Math.ceil((len + 9) / 64) * 64;
    var padded = new Uint8Array(paddedLen);
    padded.set(bytes);
    padded[len] = 0x80;
    var view = new DataView(padded.buffer);
    view.setUint32(paddedLen - 8, bitLenHi, false);
    view.setUint32(paddedLen - 4, bitLenLo, false);

    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    var h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    var w = new Uint32Array(64);

    for (var offset = 0; offset < paddedLen; offset += 64) {
      for (var i = 0; i < 16; i++) {
        w[i] = view.getUint32(offset + i * 4, false);
      }
      for (var i = 16; i < 64; i++) {
        var s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        var s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }

      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (var i = 0; i < 64; i++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }

      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }

    var out = new Uint8Array(32);
    var ov = new DataView(out.buffer);
    ov.setUint32(0, h0, false); ov.setUint32(4, h1, false);
    ov.setUint32(8, h2, false); ov.setUint32(12, h3, false);
    ov.setUint32(16, h4, false); ov.setUint32(20, h5, false);
    ov.setUint32(24, h6, false); ov.setUint32(28, h7, false);
    return out;
  }

  function hmacSha256(key, data) {
    var k = key.length > 64 ? sha256(key) : key;
    var iPad = new Uint8Array(64 + data.length);
    var oPad = new Uint8Array(64 + 32);
    for (var i = 0; i < 64; i++) {
      var b = i < k.length ? k[i] : 0;
      iPad[i] = b ^ 0x36;
      oPad[i] = b ^ 0x5c;
    }
    iPad.set(data, 64);
    oPad.set(sha256(iPad), 64);
    return sha256(oPad);
  }

  function pbkdf2HmacSha256(passwordBytes, salt, iterations, dkLen) {
    var blocks = Math.ceil(dkLen / 32);
    var out = new Uint8Array(blocks * 32);
    var saltWithIdx = new Uint8Array(salt.length + 4);
    saltWithIdx.set(salt, 0);

    for (var b = 1; b <= blocks; b++) {
      saltWithIdx[salt.length] = (b >>> 24) & 0xff;
      saltWithIdx[salt.length + 1] = (b >>> 16) & 0xff;
      saltWithIdx[salt.length + 2] = (b >>> 8) & 0xff;
      saltWithIdx[salt.length + 3] = b & 0xff;

      var u = hmacSha256(passwordBytes, saltWithIdx);
      var t = new Uint8Array(u);
      for (var iter = 1; iter < iterations; iter++) {
        u = hmacSha256(passwordBytes, u);
        for (var j = 0; j < 32; j++) {
          t[j] ^= u[j];
        }
      }
      out.set(t, (b - 1) * 32);
    }
    return out.slice(0, dkLen);
  }

  function quarterRound(s, a, b, c, d) {
    s[a] = (s[a] + s[b]) >>> 0; s[d] = rotl(s[d] ^ s[a], 16) >>> 0;
    s[c] = (s[c] + s[d]) >>> 0; s[b] = rotl(s[b] ^ s[c], 12) >>> 0;
    s[a] = (s[a] + s[b]) >>> 0; s[d] = rotl(s[d] ^ s[a], 8) >>> 0;
    s[c] = (s[c] + s[d]) >>> 0; s[b] = rotl(s[b] ^ s[c], 7) >>> 0;
  }

  function chacha20Block(keyBytes, counter, nonceBytes) {
    var kv = new DataView(keyBytes.buffer, keyBytes.byteOffset, 32);
    var nv = new DataView(nonceBytes.buffer, nonceBytes.byteOffset, 12);
    var init = new Uint32Array([
      CHACHA_CONST[0], CHACHA_CONST[1], CHACHA_CONST[2], CHACHA_CONST[3],
      kv.getUint32(0, true), kv.getUint32(4, true), kv.getUint32(8, true), kv.getUint32(12, true),
      kv.getUint32(16, true), kv.getUint32(20, true), kv.getUint32(24, true), kv.getUint32(28, true),
      counter >>> 0, nv.getUint32(0, true), nv.getUint32(4, true), nv.getUint32(8, true)
    ]);
    var work = new Uint32Array(init);
    for (var r = 0; r < 10; r++) {
      quarterRound(work, 0, 4, 8, 12);
      quarterRound(work, 1, 5, 9, 13);
      quarterRound(work, 2, 6, 10, 14);
      quarterRound(work, 3, 7, 11, 15);
      quarterRound(work, 0, 5, 10, 15);
      quarterRound(work, 1, 6, 11, 12);
      quarterRound(work, 2, 7, 8, 13);
      quarterRound(work, 3, 4, 9, 14);
    }
    var out = new Uint8Array(64);
    var ov = new DataView(out.buffer);
    for (var i = 0; i < 16; i++) {
      ov.setUint32(i * 4, (work[i] + init[i]) >>> 0, true);
    }
    return out;
  }

  function chacha20Xor(keyBytes, nonceBytes, inputBytes, initialCounter) {
    var out = new Uint8Array(inputBytes.length);
    var counter = initialCounter >>> 0;
    for (var offset = 0; offset < inputBytes.length; offset += 64) {
      var ks = chacha20Block(keyBytes, counter, nonceBytes);
      var end = Math.min(64, inputBytes.length - offset);
      for (var i = 0; i < end; i++) {
        out[offset + i] = inputBytes[offset + i] ^ ks[i];
      }
      counter = (counter + 1) >>> 0;
    }
    return out;
  }

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a[i] ^ b[i];
    }
    return diff === 0;
  }

  function decryptPayload(encObj, passcode) {
    if (!encObj || !encObj.salt || !encObj.nonce || !encObj.mac || !encObj.ciphertext) {
      throw new Error("无效的加密数据格式");
    }
    var passBytes = new TextEncoder().encode(String(passcode || ""));
    var salt = b64ToBytes(encObj.salt);
    var nonce = b64ToBytes(encObj.nonce);
    var mac = b64ToBytes(encObj.mac);
    var ciphertext = b64ToBytes(encObj.ciphertext);
    var iterations = Number(encObj.iter) || 10000;

    var derived = pbkdf2HmacSha256(passBytes, salt, iterations, 64);
    var encKey = derived.slice(0, 32);
    var macKey = derived.slice(32, 64);

    var macInput = new Uint8Array(salt.length + nonce.length + ciphertext.length);
    macInput.set(salt, 0);
    macInput.set(nonce, salt.length);
    macInput.set(ciphertext, salt.length + nonce.length);

    var expectedMac = hmacSha256(macKey, macInput);
    if (!constantTimeEqual(expectedMac, mac)) {
      throw new Error("访问口令不正确");
    }

    var plainBytes = chacha20Xor(encKey, nonce, ciphertext, 1);
    var jsonStr = new TextDecoder("utf-8").decode(plainBytes);
    return JSON.parse(jsonStr);
  }

  global.FitnessCrypto = {
    decryptPayload: decryptPayload
  };
})(window);
