// SHA-256 / HMAC-SHA256 en JavaScript pur (fonctionne aussi hors HTTPS, où crypto.subtle est indisponible).
'use strict';
window.SHA = (() => {
  const premiers = []; for (let n = 2; premiers.length < 64; n++) if (premiers.every((p) => n % p)) premiers.push(n);
  const frac = (x) => ((x - Math.floor(x)) * 4294967296) >>> 0;
  const K = premiers.map((p) => frac(Math.cbrt(p)));
  const H0 = premiers.slice(0, 8).map((p) => frac(Math.sqrt(p)));
  const ror = (x, n) => (x >>> n) | (x << (32 - n));

  function sha256(octets) {
    const l = octets.length;
    const buf = new Uint8Array(((l + 9 + 63) >> 6) << 6);
    buf.set(octets); buf[l] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(buf.length - 4, (l * 8) >>> 0);
    dv.setUint32(buf.length - 8, Math.floor((l * 8) / 4294967296));
    const H = H0.slice(); const W = new Uint32Array(64);
    for (let i = 0; i < buf.length; i += 64) {
      for (let j = 0; j < 16; j++) W[j] = dv.getUint32(i + j * 4);
      for (let j = 16; j < 64; j++) {
        const s0 = ror(W[j - 15], 7) ^ ror(W[j - 15], 18) ^ (W[j - 15] >>> 3);
        const s1 = ror(W[j - 2], 17) ^ ror(W[j - 2], 19) ^ (W[j - 2] >>> 10);
        W[j] = (W[j - 16] + s0 + W[j - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let j = 0; j < 64; j++) {
        const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[j] + W[j]) >>> 0;
        const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    const out = new Uint8Array(32); const ov = new DataView(out.buffer);
    H.forEach((x, i) => ov.setUint32(i * 4, x));
    return out;
  }
  const utf8 = (s) => new TextEncoder().encode(s);
  const hexVersOctets = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
  const hex = (o) => [...o].map((x) => x.toString(16).padStart(2, '0')).join('');
  function hmac(cle, message) {
    let k = cle.length > 64 ? sha256(cle) : cle;
    const bloc = new Uint8Array(64); bloc.set(k);
    const ipad = bloc.map((x) => x ^ 0x36), opad = bloc.map((x) => x ^ 0x5c);
    const interne = new Uint8Array(64 + message.length); interne.set(ipad); interne.set(message, 64);
    const h1 = sha256(interne);
    const externe = new Uint8Array(96); externe.set(opad); externe.set(h1, 64);
    return sha256(externe);
  }
  return { sha256, hmac, utf8, hex, hexVersOctets, hmacHex: (cleHex, texte) => hex(hmac(hexVersOctets(cleHex), utf8(texte))) };
})();
