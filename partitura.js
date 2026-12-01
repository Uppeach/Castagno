/* partitura.js — la stessa partitura di lunazione (github.com/Uppeach/Lunazione), copiata identica.
   Capitoli di 20 minuti, tonalità che girano sul circolo delle quinte: castagno e lunazione,
   ascoltate nello stesso istante, suonano nella stessa tonalità. Non modificare qui: si cambia in lunazione e si ricopia. */
/* THE SCORE: pure functions of time. No audio, no DOM, no state.
   Every decision uses only integer hashing and + - * / on doubles, so it is bit-identical on every IEEE-754 engine. */
var SCORE = (() => {
  const CH = 1200, XF = 90;                       // a chapter is 20 minutes; neighbours overlap for 90 s
  const hash = (...xs) => {                        // integers in, float in [0,1) out
    let h = 0x811c9dc5 | 0;
    for (const x of xs) { h = Math.imul(h ^ (x | 0), 0x01000193); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; }
    h = Math.imul(h ^ (h >>> 16), 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  };
  const rng = seed => {                            // mulberry32 (public domain)
    let s = seed | 0;
    return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = t + Math.imul(t ^ (t >>> 7), 61 | t) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const KEYS = ['do', 'do♯', 're', 'mi♭', 'mi', 'fa', 'fa♯', 'sol', 'la♭', 'la', 'si♭', 'si'];
  const MAJ = [0, 2, 4, 5, 7, 9, 11], PENT = [0, 2, 4, 7, 9], NUM = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  /* HARMONY. The key signature takes one step round the circle of fifths per chapter, so neighbours differ by one note
     (going up a fifth, the signature's 4th degree is raised: fa becomes fa♯). Every mode below lives inside the signature.
     Each mode has its own idiomatic vamp, an opening chord that avoids the note just added and a closing chord that avoids
     the note about to change: both are pivot chords shared with the neighbouring key. The tapes only play the signature's
     major pentatonic, which never contains either changing note. So when two chapters overlap, the one note that differs
     between their keys is never heard.
     [name, centre above the signature's major tonic, progressions in the mode's degrees, opening degree, closing degree,
      a rarer chord that turns up once in the middle of each chapter, still inside the signature] */
  const MODES = [
    ['ionio', 0, [[0, 4, 5, 3], [0, 3], [0, 5, 3, 4], [0, 2, 3, 0]], 0, 0, 1],
    ['eolio', 9, [[0, 5, 2, 6], [0, 6, 5, 6], [0, 3], [0, 5]], 0, 0, 3],
    ['lidio', 5, [[0, 1]], 0, 1, 5],
    ['dorico', 2, [[0, 3], [0, 3, 0, 6]], 0, 3, 2],
    ['misolidio', 7, [[0, 6, 3, 0], [0, 6]], 6, 0, 5]];
  const REG = { voce: [1, 2, 2], vetro: [2, 3, 1], feltro: [1, 3, 0], soffio: [1, 2, 3] };   // [low octave, high octave, extra degrees]
  const OPEN = XF, CLOSE = CH - 30;          // opening chord until XF, closing chord from 30 s before the next key arrives
  const cache = new Map();
  const mod = (a, n) => ((a % n) + n) % n;
  const near = (pc, target) => target + mod(pc - target + 6, 12) - 6;   // the octave of a pitch class nearest to target

  function chapter(k) {
    if (cache.has(k)) return cache.get(k);
    const r = rng(Math.floor(hash(k, 1) * 4294967296));
    const pick = a => a[Math.floor(r() * a.length)], rr = (a, b) => a + r() * (b - a);
    const sig = mod(7 * k, 12);                       // one step clockwise round the circle of fifths per chapter
    const [mode, off, progs, sDeg, eDeg, rare] = pick(MODES), mi = MAJ.indexOf(off), root = mod(sig + off, 12);
    const scale = MAJ.map((_, i) => mod(MAJ[(mi + i) % 7] - off, 12)), base = 36 + root;
    const deg = d => base + scale[mod(d, 7)] + 12 * Math.floor(d / 7);               // chords: the mode's own degrees
    const pent = d => 36 + sig + PENT[mod(d, 5)] + 12 * Math.floor(d / 5);          // tapes: the signature's major pentatonic
    const prog = pick(progs), chordLen = pick([60, 75, 90, 105]);
    const drone = { cut: rr(380, 750), lfoP: rr(23, 41), level: rr(0.8, 1.1) };
    const tex = r() < 0.8 ? { level: rr(0.6, 1.1), f: rr(380, 900), wp: rr(7, 13) } : null;
    const loops = [];
    for (let v = 0, n = pick([4, 5, 5, 6]); v < n; v++) {
      const timbre = pick(['voce', 'voce', 'vetro', 'feltro', 'feltro', 'soffio']), [lo, hi, ex] = REG[timbre];
      let P; do { P = Math.round(rr(13, 44) * 100) / 100; } while (loops.some(q => Math.abs(q.P - P) < 1.7));   /* tapes that nearly match would stay in step for hours */
      const m = pick([1, 1, 2, 2, 3]);
      const notes = [Math.floor(rr(lo * 5, hi * 5 + ex + 1))];
      for (let j = 1; j < m; j++) notes.push(clamp(notes[j - 1] + pick([-2, -1, 1, 1, 2]), lo * 5, hi * 5 + ex));
      const off2 = [0]; for (let j = 1; j < m; j++) off2.push(off2[j - 1] + rr(1.5, 4.5));
      loops.push({ timbre, P, phi: r() * P, notes, off: off2, e: v === 0 ? 0 : rr(0.05, 0.8), pan: rr(-0.7, 0.7), gain: rr(0.8, 1.1),
                   att: rr(1.5, 3.5), hold: rr(1.5, 4), rel: rr(4, 8), dec: rr(4.5, 8), ratio: pick([2, 3.5, 1.5, 4]),
                   vowel: pick([[730, 1090], [570, 840], [440, 1020], [300, 870]]) });
    }
    const slots = Math.floor((CLOSE - 10 - OPEN - 1e-9) / chordLen) + 1, jr = 1 + Math.floor(hash(k, 3) * Math.max(1, slots - 2));
    const c = { k, sig, root, key: KEYS[root], mode, scale, base, deg, pent, sDeg, eDeg, rare, jr, prog, chordLen, drone, tex, loops };
    cache.set(k, c); if (cache.size > 24) cache.delete(cache.keys().next().value);
    return c;
  }
  /* how full the music is: thin at the edges of a chapter, fullest in the middle */
  const intensity = (t, k) => { const u = clamp((t - k * CH) / CH, 0, 1); return 0.3 + 0.7 * 16 * u * u * (1 - u) * (1 - u); };
  /* the level of a chapter: in over XF, out over XF while the next one comes in */
  const env = (t, k) => { const s = k * CH, e = s + CH; return t < s ? 0 : t < s + XF ? (t - s) / XF : t < e ? 1 : t < e + XF ? 1 - (t - e) / XF : 0; };
  /* the drone's chord at time t: opening pivot, then the mode's vamp, then the closing pivot.
     Four voices: the root in the bass and three upper voices, each kept near its own register so common tones stay put */
  function chordAt(k, t) {
    const c = chapter(k), u = t - k * CH;
    const j = u < OPEN ? -1 : u >= CLOSE ? -2 : Math.min(Math.floor((u - OPEN) / c.chordLen), Math.floor((CLOSE - 10 - OPEN - 1e-9) / c.chordLen));
    const d = j === -1 ? c.sDeg : j === -2 ? c.eDeg : j === c.jr ? c.rare : c.prog[j % c.prog.length];
    const rt = mod(c.deg(d), 12), third = mod(c.deg(d + 2), 12), fifth = mod(c.deg(d + 4), 12);
    const pset = PENT.map(x => mod(c.sig + x, 12));
    const ext = pset.includes(mod(rt + 2, 12)) ? mod(rt + 2, 12) : pset.includes(mod(rt + 9, 12)) ? mod(rt + 9, 12) : rt;   /* add9 or add6, only from the pentatonic */
    /* while the old chapter is still fading, hold back the one note that would rub against its tonic (the new key's 3rd
       degree, a semitone below the old tonic): the opening sounds open, and the colour arrives once the old key has gone */
    /* and before the turn, the old key lets go of its leading tone, a semitone below the note the next key will open on */
    const shy = mod(c.sig + 4, 12), lead = mod(c.sig + 11, 12);
    const held = p => (j === -1 && p === shy) || (j === -2 && p === lead);
    const raw = [third, fifth, ext], keep = raw.filter(p => !held(p));
    const fill = [mod(rt + 7, 12), mod(c.sig + 7, 12), mod(c.sig + 2, 12), mod(c.sig + 9, 12), c.sig].filter(p => pset.includes(p) && p !== shy && p !== rt && !keep.includes(p));
    const pcs = raw.map(p => (held(p) ? (fill.shift() ?? rt) : p)), T = [55, 60, 64];   /* a held-back note gives its place to a pentatonic one */
    let best = null, bd = 1e9;
    for (const o of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const ns = o.map((q, i) => near(pcs[q], T[i])), dist = ns.reduce((a, n, i) => a + Math.abs(n - T[i]), 0);
      if (dist < bd) { bd = dist; best = ns; }
    }
    const acc = c.scale[mod(d, 7)] < MAJ[mod(d, 7)] ? '♭' : '', minor = mod(third - rt, 12) === 3;
    return { j, d, roman: acc + (minor ? NUM[mod(d, 7)].toLowerCase() : NUM[mod(d, 7)]), notes: [34 + mod(rt - 34, 12), ...best] };
  }
  /* the moments a chapter's drone may change chord */
  function chordTimes(k) {
    const c = chapter(k), s = k * CH, out = [s + OPEN];
    for (let j = 1; s + OPEN + j * c.chordLen < s + CLOSE - 10; j++) out.push(s + OPEN + j * c.chordLen);   /* never two changes within 10 s: each fade gets its room */
    out.push(s + CLOSE); return out;
  }
  /* every note that starts in [from, to): the same list whichever way the time is cut into windows */
  function events(from, to) {
    const out = [];
    for (let k = Math.floor((from - CH - XF) / CH); k <= Math.floor(to / CH); k++) {
      const c = chapter(k), s = k * CH, last = s + CH + XF * 0.7;
      if (last <= from || s >= to) continue;
      c.loops.forEach((L, v) => L.off.forEach((off, j) => {
        const o = s + L.phi + off;
        for (let n = Math.max(0, Math.ceil((Math.max(from, s) - o) / L.P) - 1); ; n++) {
          const t = o + n * L.P;
          if (t >= to || t >= last) break;
          if (t < from) continue;
          if (hash(k, v * 16 + j, n, 7) < 0.12) continue;          // a splice that does not catch
          if (t < s + OPEN && mod(c.pent(L.notes[j]) - c.sig, 12) === 4) continue;   // the same held-back note, on the tapes
          const w = clamp((intensity(t, k) - L.e) / 0.15, 0, 1);
          if (w <= 0) continue;                                    // this tape is not in yet
          const up = hash(k, v * 16 + j, n, 9) < 0.08 ? 12 : 0;
          out.push({ t, k, v, j, n, midi: c.pent(L.notes[j]) + up, w: w * L.gain });
        }
      }));
    }
    return out.sort((a, b) => a.t - b.t || a.k - b.k || a.v - b.v || a.j - b.j);
  }
  /* the real moon: mean synodic month (NASA, 29.530588 days) counted from the new moon of 2025-12-20 01:43 UT.
     It shapes light and colour only, never a decision, so its rounding cannot split listeners apart */
  const SYN = 29.530588 * 86400, NEW0 = Date.UTC(2025, 11, 20, 1, 43) / 1000;
  const moon = t => { const p = (((t - NEW0) / SYN) % 1 + 1) % 1; return { p, lit: (1 - Math.cos(2 * Math.PI * p)) / 2 }; };
  /* the weather of a chapter: rain with birds, or the synthetic wind, or still air. The darker the moon at the chapter's start,
     the likelier the rain (about one chapter in three while there is a single recording). Darkness is |2p - 1| on the phase, plain arithmetic, so every engine agrees */
  function weather(k) {
    const p = moon(k * CH).p, dark = Math.abs(2 * p - 1);
    return hash(k, 11) < 0.2 + 0.3 * dark ? 'pioggia' : chapter(k).tex ? 'vento' : null;
  }
  return { CH, XF, hash, rng, chapter, intensity, env, chordAt, chordTimes, events, moon, weather };
})();
