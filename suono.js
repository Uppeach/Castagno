/* suono.js — il paesaggio sonoro di castagno.
   Due strati.
   1. MUSICA: nastri lenti alla maniera di Music for Airports. Pianoforte lontano e soffio di canna, loop di 27–79 secondi
      che non tornano mai in fase, sulle tonalità della partitura di lunazione (partitura.js). Sotto, un canneto: gli accordi
      della partitura tenuti a lungo dalla canna, appena udibili. Tutto deriva dall'orologio: chi ascolta nello stesso istante
      sente le stesse note.
   2. NATURA: vento, foglie, lago, pioggia, uccelli, grilli, cicale, civetta, campane dei borghi, e i suoni degli eventi.
      Segue la scena (stagione, ora, meteo, vento) che index.html pubblica in window.__scena.
   Tutti i suoni sono sintetizzati: niente file. Ogni strato ha uno "slot" (SLOT) per sostituirlo con un foley vero. */
var SUONO = (() => {
  const S = SCORE, CH = S.CH, XF = S.XF;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mod = (a, n) => ((a % n) + n) % n;
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12), frac = x => x - Math.floor(x);
  let clockFix = 0;
  const realNow = () => Date.now() / 1000 + clockFix;
  /* sul sito ospitato, l'ora del server corregge gli orologi sbagliati, come in lunazione */
  if (/^https:/.test(location.protocol) && !/claude/.test(location.hostname)) {
    const t0 = Date.now();
    fetch(location.pathname + '?ora=' + t0, { method: 'HEAD', cache: 'no-store' }).then(r => {
      const d = r.headers.get('date'), t1 = Date.now();
      if (d) { const fix = (Date.parse(d) + 500 - (t0 + t1) / 2) / 1000; if (Math.abs(fix) > 2) clockFix = fix; }
    }).catch(() => {});
  }

  /* ── CASTAGNO'S TAPES: its own loops on the shared harmony. Long periods, long notes, few voices. */
  const tcache = new Map();
  function tapes(k) {
    if (tcache.has(k)) return tcache.get(k);
    const r = S.rng(Math.floor(S.hash(k, 207) * 4294967296)), rr = (a, b) => a + r() * (b - a), pick = a => a[Math.floor(r() * a.length)];
    const L = [], n = pick([4, 5, 5, 6]);
    for (let v = 0; v < n; v++) {
      const timbre = v === 0 ? 'piano' : v === 1 ? 'canna' : pick(['piano', 'canna', 'piano']);
      const [lo, hi] = timbre === 'piano' ? [9, 19] : [6, 14];
      let P; do { P = Math.round(rr(27, 79) * 100) / 100; } while (L.some(q => Math.abs(q.P - P) < 2.3));
      const m = pick([1, 1, 1, 2]), notes = [Math.floor(rr(lo, hi + 1))];
      if (m === 2) notes.push(clamp(notes[0] + pick([-2, -1, 1, 2]), lo, hi));
      L.push({ timbre, P, phi: r() * P, notes, off: m === 2 ? [0, rr(2.5, 6)] : [0], e: v < 2 ? 0 : rr(0.1, 0.75),
               pan: rr(-0.75, 0.75), gain: rr(0.8, 1.05), att: rr(2.2, 4.2), hold: rr(2, 4.5), rel: rr(5, 9), dec: rr(7, 12) });
    }
    tcache.set(k, L); if (tcache.size > 12) tcache.delete(tcache.keys().next().value);
    return L;
  }
  function notesIn(from, to) {
    const out = [];
    for (let k = Math.floor((from - CH - XF) / CH); k <= Math.floor(to / CH); k++) {
      const c = S.chapter(k), s = k * CH, last = s + CH + XF * 0.7;
      if (last <= from || s >= to) continue;
      tapes(k).forEach((L, v) => L.off.forEach((off, j) => {
        const o = s + L.phi + off;
        for (let n = Math.max(0, Math.ceil((Math.max(from, s) - o) / L.P) - 1); ; n++) {
          const t = o + n * L.P;
          if (t >= to || t >= last) break;
          if (t < from) continue;
          if (S.hash(k, 300 + v * 16 + j, n, 7) < 0.18) continue;                              // a splice that does not catch
          const midi = c.pent(L.notes[j]);
          if (t < s + XF && mod(midi - c.sig, 12) === 4) continue;                             // lunazione's held-back note
          const w = clamp((S.intensity(t, k) - L.e) / 0.15, 0, 1) * S.env(t, k);
          if (w <= 0.02) continue;
          out.push({ t, k, v, n, midi, w: w * L.gain, L });
        }
      }));
    }
    return out.sort((a, b) => a.t - b.t);
  }
  /* the reed bed: each chord of the score, held by three soft reeds while it lasts */
  function chordsIn(from, to) {
    const out = [];
    for (let k = Math.floor((from - CH) / CH); k <= Math.floor(to / CH); k++) {
      const ts = S.chordTimes(k);
      ts.forEach((t, i) => {
        if (t < from || t >= to) return;
        const end = i + 1 < ts.length ? ts[i + 1] : (k + 1) * CH + XF;
        out.push({ t, end, k, notes: S.chordAt(k, t + 1).notes.slice(1), w: S.env(t + 1, k) });
      });
    }
    return out;
  }

  /* ── AUDIO GRAPH */
  let ctx = null, on = false, off = 0, timer = null, lastTo = 0, natLast = 0;
  let master, musicBus, natBus, revIn, musicWet, natWet, noise, nat = null;
  const A = w => w - off;
  const LEV = { music: 0.9, nat: 1.0, bed: 0.3 };   // music on top; creatures below it; the continuous hiss of wind, water and rain well below
  const SLOT = {};   // nome → AudioBuffer: un foley che sostituisce uno strato sintetico (vento, lago, pioggia, cicale)
  function build() {
    const sr = ctx.sampleRate, R = S.rng(20261201);
    const G = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
    noise = ctx.createBuffer(2, sr * 6, sr);
    for (let c = 0; c < 2; c++) { const d = noise.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1; }
    const ir = ctx.createBuffer(2, sr * 8, sr);              // a wide, dark valley
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let y = 0;
      for (let i = Math.floor(sr * 0.03); i < d.length; i++) { const t = i / sr; y += 0.28 * ((R() * 2 - 1) * Math.exp(-t * 0.48) - y); d[i] = y * (0.3 * Math.exp(-t * 0.42) + 0.02) * 3; }
    }
    master = G(0);
    /* a softer top, as on every release: a gentle shelf from 3 kHz and a low-pass that rounds off the air */
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 6800; tone.Q.value = 0.5;
    const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 3200; shelf.gain.value = -4.5;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -22; comp.ratio.value = 3; comp.knee.value = 12; comp.attack.value = 0.05; comp.release.value = 0.7;
    const lim = ctx.createWaveShaper();
    lim.curve = new Float32Array(4097).map((_, i) => { const y = (i / 2048 - 1) * 1.5, a = Math.abs(y); return Math.sign(y) * (a <= 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)); });
    master.connect(shelf); shelf.connect(tone); tone.connect(comp); comp.connect(lim); lim.connect(ctx.destination);
    const rev = ctx.createConvolver(); rev.buffer = ir; revIn = G(1); const revOut = G(0.85);
    revIn.connect(rev); rev.connect(revOut); revOut.connect(master);
    musicBus = G(LEV.music); musicBus.connect(master); musicWet = G(LEV.music); musicWet.connect(revIn);
    natBus = G(LEV.nat); natBus.connect(master); natWet = G(LEV.nat); natWet.connect(revIn);   // each layer's reverb send follows its own level
    /* two long echoes, left and right, for the far piano */
    const dly = G(0.22); musicBus.connect(dly);
    [[1.73, -0.7], [2.61, 0.7]].forEach(([t, p]) => {
      const d = ctx.createDelay(4), fb = G(0.36), lp = ctx.createBiquadFilter(), pn = ctx.createStereoPanner();
      d.delayTime.value = t; lp.type = 'lowpass'; lp.frequency.value = 1900; pn.pan.value = p;
      dly.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(pn); pn.connect(revIn); pn.connect(master);
    });
    nat = natureGraph(G);
  }
  const G = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const F = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const O = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; };
  const PAN = p => { const n = ctx.createStereoPanner(); n.pan.value = clamp(p, -1, 1); return n; };
  /* a sound placed in the valley: dry share, reverb share */
  function place(node, pan, dry, wet, bus) { const pn = PAN(pan), d = G(dry), w = G(wet); node.connect(pn); pn.connect(d); pn.connect(w); d.connect(bus || natBus); w.connect(natWet); }

  /* ── MUSIC VOICES */
  function piano(t0, f, w, pan, dec) {           // a felt piano heard across the water: dark, slow, a breath of hammer
    const env = G(0), lp = F('lowpass', Math.min(2300, f * 3.2), 0.5), end = t0 + dec * 1.7;
    [[1, 1], [2.0, 0.26], [3.01, 0.06], [1.0013, 0.5]].forEach(([h, a]) => { const x = O('sine', f * h), g = G(a); x.connect(g); g.connect(lp); x.start(t0); x.stop(end); });
    lp.connect(env);
    env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(0.11 * w, t0 + 0.012); env.gain.setTargetAtTime(0, t0 + 0.02, dec / 4.2);
    const hs = ctx.createBufferSource(), hl = F('lowpass', 1300), hg = G(0.012 * w);
    hg.gain.setTargetAtTime(0, t0, 0.01); hs.buffer = noise; hs.connect(hl); hl.connect(hg); hg.connect(env); hs.start(t0, frac(f) * 4, 0.06);
    const pn = PAN(pan), dry = G(0.45), wet = G(0.9); env.connect(pn); pn.connect(dry); pn.connect(wet); dry.connect(musicBus); wet.connect(musicWet);
  }
  function canna(t0, f, w, pan, att, hold, rel, lvl) {   // a reed pipe made of breath: a soft tone inside its own wind
    const env = G(0), x = O('triangle', f), h2 = O('sine', f * 2), h2g = G(0.12), og = G(0.55), nz = ctx.createBufferSource(), bp = F('bandpass', f, 12), ng = G(1.6), lp = F('lowpass', Math.min(f * 3.2, 3200), 0.5);
    const vib = O('sine', 4.1 + pan), vg = G(f * 0.0025); vib.connect(vg); vg.connect(x.frequency); vg.connect(h2.frequency);
    x.frequency.setValueAtTime(f * 0.991, t0); x.frequency.setTargetAtTime(f, t0, 0.5);     // the breath settles onto the note
    nz.buffer = noise; nz.loop = true;
    x.connect(og); h2.connect(h2g); h2g.connect(og); og.connect(lp); nz.connect(bp); bp.connect(ng); ng.connect(lp); lp.connect(env);
    const pk = (lvl || 0.07) * w, end = t0 + att + hold + rel * 2.6;
    env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(pk, t0 + att); env.gain.setValueAtTime(pk, t0 + att + hold); env.gain.setTargetAtTime(0, t0 + att + hold, rel / 3);
    [x, h2, vib].forEach(o => { o.start(t0); o.stop(end); }); nz.start(t0, frac(f * 0.37) * 5); nz.stop(end);
    const pn = PAN(pan), dry = G(0.5), wet = G(0.8); env.connect(pn); pn.connect(dry); pn.connect(wet); dry.connect(musicBus); wet.connect(musicWet);
  }
  function glass(t0, f, w, pan) {                // a struck glass: for falling stars
    const car = O('sine', f), md = O('sine', f * 3.5), mg = G(f * 1.4), env = G(0);
    mg.gain.setValueAtTime(f * 1.4, t0); mg.gain.setTargetAtTime(f * 0.03, t0, 0.5); md.connect(mg); mg.connect(car.frequency); car.connect(env);
    env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(0.05 * w, t0 + 0.006); env.gain.setTargetAtTime(0, t0 + 0.01, 1.4);
    [car, md].forEach(o => { o.start(t0); o.stop(t0 + 7); });
    const pn = PAN(pan), dry = G(0.4), wet = G(1); env.connect(pn); pn.connect(dry); pn.connect(wet); dry.connect(musicBus); wet.connect(musicWet);
  }

  /* ── NATURE: continuous beds steered by the scene */
  function natureGraph() {
    const src = (o) => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.start(0, o); return s; };
    const wind = src(0.3), wbp = F('bandpass', 420, 0.6), wg = G(0); wind.connect(wbp); wbp.connect(wg); place(wg, -0.2, 0.9, 0.35);
    const wind2 = src(2.1), wbp2 = F('bandpass', 260, 0.9), wg2 = G(0); wind2.connect(wbp2); wbp2.connect(wg2); place(wg2, 0.35, 0.9, 0.3);
    const leaf = src(1.2), lhp = F('highpass', 2600), llp = F('lowpass', 7500), lg = G(0); leaf.connect(lhp); lhp.connect(llp); llp.connect(lg); place(lg, 0.25, 0.8, 0.2);
    const water = src(3.3), wlp = F('lowpass', 420, 0.5), wag = G(0), lapA = O('sine', 0.23), lapB = O('sine', 0.41), la = G(0), lb = G(0);
    lapA.connect(la); lapB.connect(lb); la.connect(wag.gain); lb.connect(wag.gain); lapA.start(); lapB.start();
    water.connect(wlp); wlp.connect(wag); place(wag, -0.35, 0.85, 0.25);
    const rain = src(4.4), rhp = F('highpass', 900), rlp = F('lowpass', 4600), rg = G(0); rain.connect(rhp); rhp.connect(rlp); rlp.connect(rg); place(rg, 0, 0.9, 0.3);
    const cic = src(5.1), cbp = F('bandpass', 5600, 4), cam = O('square', 190), camg = G(0), cg = G(0);
    cam.connect(camg); camg.connect(cg.gain); cam.start(); cic.connect(cbp); cbp.connect(cg); place(cg, 0.5, 0.7, 0.3);
    return { wbp, wg, wbp2, wg2, lg, wag, la, lb, rg, cg, camg };
  }
  const tgt = (p, v, tc) => p.setTargetAtTime(v, ctx.currentTime, tc || 0.6);
  function natureUpdate(sc) {
    const B = LEV.bed, w = sc.w, g = sc.gust, muff = 1 - 0.35 * sc.cover, quiet = sc.ev && sc.ev.storni ? 0.8 : 1;
    tgt(nat.wbp.frequency, 280 + 520 * w + 260 * g, 1.2); tgt(nat.wg.gain, B * (0.012 + 0.11 * Math.pow(w, 1.5) * (0.6 + 0.8 * g)) * muff * quiet, 0.9);
    tgt(nat.wbp2.frequency, 180 + 220 * w, 2); tgt(nat.wg2.gain, B * (0.01 + 0.05 * w) * muff, 2);
    tgt(nat.lg.gain, B * (0.004 + 0.05 * w * (0.25 + sc.leaf) * (0.4 + g)) * (1 - 0.6 * sc.cover), 0.4);
    const lap = B * (0.012 + 0.03 * w + 0.02 * sc.rainI); tgt(nat.wag.gain, lap, 1.5); tgt(nat.la.gain, lap * 0.6, 1.5); tgt(nat.lb.gain, lap * 0.35, 1.5);
    tgt(nat.rg.gain, B * 0.05 * sc.rainI, 1.5);
    const cicada = sc.p > 1.1 && sc.p < 1.85 && sc.alt > 18 && sc.rainI < 0.05 ? (0.5 + 0.5 * Math.sin(realNow() * 0.11)) * 0.03 * clamp((sc.alt - 18) / 10, 0, 1) : 0;
    tgt(nat.cg.gain, B * cicada * 0.4, 2); tgt(nat.camg.gain, B * cicada, 2);
  }

  /* transient creatures, from a hashed clock so every listener hears the same ones */
  const H = (b, k) => S.hash(b | 0, k, Math.floor(b / 4294967296));
  function bird(t0, sp, pan, lvl) {
    const out = G(lvl), pn = out; place(pn, pan, 0.55, 0.45);
    const note = (t, f1, f2, d, a) => { const o = O('sine', f1), e = G(0); o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d);
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(a, t + 0.01); e.gain.setTargetAtTime(0, t + d * 0.6, d * 0.25); o.connect(e); e.connect(out); o.start(t); o.stop(t + d + 0.2); };
    const r = S.rng(Math.floor(t0 * 1000));
    if (sp === 0) { const n = 3 + Math.floor(r() * 3); for (let i = 0; i < n; i++) { note(t0 + i * 0.3, 4600, 4300, 0.1, 0.5); note(t0 + i * 0.3 + 0.14, 3300, 3200, 0.11, 0.45); } }        // cinciallegra: ti-tu ti-tu
    else if (sp === 1) { let t = t0; for (let i = 0, n = 5 + Math.floor(r() * 4); i < n; i++) { const f = 1500 + r() * 1300, d = 0.12 + r() * 0.25; note(t, f, f * (0.9 + r() * 0.25), d, 0.6); t += d + 0.04 + r() * 0.08; } } // merlo: a fluted phrase
    else if (sp === 2) { let t = t0; for (let i = 0, n = 8 + Math.floor(r() * 8); i < n; i++) { const f = 3200 + r() * 3800, d = 0.04 + r() * 0.08; note(t, f, f * (0.85 + r() * 0.35), d, 0.35); t += d + 0.01; } }   // pettirosso: a thin, quick warble
    else { for (let i = 0, n = 2 + Math.floor(r() * 3); i < n; i++) note(t0 + i * (0.18 + r() * 0.2), 3400 + r() * 900, 2800, 0.06, 0.4); }                                      // passeri
  }
  function cricket(t0, pan) { const o = O('sine', 4700 + (pan + 1) * 120), e = G(0); o.connect(e); place(e, pan, 0.6, 0.2);
    for (let i = 0; i < 3; i++) { const t = t0 + i * 0.038; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.012, t + 0.004); e.gain.linearRampToValueAtTime(0, t + 0.02); } o.start(t0); o.stop(t0 + 0.2); }
  function owl(t0, pan) {                         // allocco: hooo ... hu-hu-hu-hooo
    const out = G(0.05); place(out, pan, 0.4, 0.9);
    const hoot = (t, d, f) => { const o = O('sine', f), e = G(0), lp = F('lowpass', 900); o.frequency.setValueAtTime(f * 1.04, t); o.frequency.linearRampToValueAtTime(f, t + d * 0.4);
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(1, t + 0.08); e.gain.setTargetAtTime(0, t + d * 0.7, d * 0.15); o.connect(lp); lp.connect(e); e.connect(out); o.start(t); o.stop(t + d + 0.5); };
    hoot(t0, 0.9, 430); [0, 0.32, 0.64].forEach(d => hoot(t0 + 3.2 + d, 0.22, 470)); hoot(t0 + 4.3, 1.4, 440);
  }
  function bell(t0, midi, pan, lvl) {             // a village bell across the valley, tuned to the score's key
    const f = mtof(midi), out = G(0), lp = F('lowpass', 2400);
    [[0.5, 0.5], [1, 1], [2, 0.5], [3, 0.22], [4.2, 0.08], [5.4, 0.04]].forEach(([h, a], i) => { const o = O('sine', f * h), g = G(a); g.gain.setTargetAtTime(0, t0 + 0.01, 1.6 / (1 + i * 0.6)); o.connect(g); g.connect(lp); o.start(t0); o.stop(t0 + 8); });
    lp.connect(out); out.gain.setValueAtTime(0, t0); out.gain.linearRampToValueAtTime(lvl, t0 + 0.004); out.gain.setTargetAtTime(0, t0 + 0.01, 2.2);
    place(out, pan, 0.25, 1);
  }
  function drop(t0, pan) { const f = 1600 + Math.random() * 2400, o = O('sine', f), e = G(0); o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * 1.5, t0 + 0.05);
    e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(0.02 * LEV.bed * 1.6, t0 + 0.003); e.gain.setTargetAtTime(0, t0 + 0.006, 0.02); o.connect(e); place(e, pan, 0.8, 0.15); o.start(t0); o.stop(t0 + 0.2); }
  function wings(t0, pan, lvl) { const s = ctx.createBufferSource(), bp = F('bandpass', 900, 0.6), e = G(0); s.buffer = noise; s.connect(bp); bp.connect(e); place(e, pan, 0.7, 0.4);
    bp.frequency.setValueAtTime(600, t0); bp.frequency.linearRampToValueAtTime(1500, t0 + 1.5); e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(lvl, t0 + 0.9); e.gain.linearRampToValueAtTime(0, t0 + 3);
    s.start(t0, Math.random() * 3); s.stop(t0 + 3.2); }
  function heron(t0, pan) { const o = O('sawtooth', 310), e = G(0), bp = F('bandpass', 900, 1.5); o.frequency.setValueAtTime(330, t0); o.frequency.linearRampToValueAtTime(260, t0 + 0.45);
    e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(0.03, t0 + 0.03); e.gain.setTargetAtTime(0, t0 + 0.3, 0.08); o.connect(bp); bp.connect(e); place(e, pan, 0.5, 0.7); o.start(t0); o.stop(t0 + 0.9); }

  /* ── FEASTS AND LIFE */
  function boom(t0, pan, big) {                   // a firework across the valley: the thump, the air, then the crackle
    const th = O('sine', 55), tg = G(0); th.frequency.setValueAtTime(70, t0); th.frequency.exponentialRampToValueAtTime(38, t0 + 0.5);
    tg.gain.setValueAtTime(0, t0); tg.gain.linearRampToValueAtTime(big ? 0.22 : 0.14, t0 + 0.01); tg.gain.setTargetAtTime(0, t0 + 0.02, 0.22); th.connect(tg); place(tg, pan, 0.6, 0.6);
    th.start(t0); th.stop(t0 + 2);
    const nz = ctx.createBufferSource(), lp = F('lowpass', 420), ng = G(0); nz.buffer = noise; nz.connect(lp); lp.connect(ng); place(ng, pan, 0.4, 0.9);
    ng.gain.setValueAtTime(0, t0); ng.gain.linearRampToValueAtTime(big ? 0.12 : 0.08, t0 + 0.02); ng.gain.setTargetAtTime(0, t0 + 0.05, 0.35); nz.start(t0, Math.random() * 4); nz.stop(t0 + 3);
    for (let i = 0, k = big ? 26 : 14; i < k; i++) { const tc = t0 + 0.4 + Math.random() * 1.4, c = ctx.createBufferSource(), hp = F('highpass', 2500), cg = G(0);
      c.buffer = noise; c.connect(hp); hp.connect(cg); cg.gain.setValueAtTime(0, tc); cg.gain.linearRampToValueAtTime(0.025, tc + 0.002); cg.gain.setTargetAtTime(0, tc + 0.004, 0.012);
      place(cg, pan + (Math.random() - 0.5) * 0.4, 0.5, 0.5); c.start(tc, Math.random() * 5); c.stop(tc + 0.1); }
  }
  function plop(t0, pan, lvl) {                    // something dropping into still water
    const o = O('sine', 700), e = G(0); o.frequency.setValueAtTime(900, t0); o.frequency.exponentialRampToValueAtTime(260, t0 + 0.09);
    e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(lvl, t0 + 0.005); e.gain.setTargetAtTime(0, t0 + 0.03, 0.04); o.connect(e); place(e, pan, 0.7, 0.4); o.start(t0); o.stop(t0 + 0.4);
    const nz = ctx.createBufferSource(), bp = F('bandpass', 1800, 1.2), ng = G(0); nz.buffer = noise; nz.connect(bp); bp.connect(ng); place(ng, pan, 0.6, 0.3);
    ng.gain.setValueAtTime(0, t0); ng.gain.linearRampToValueAtTime(lvl * 0.4, t0 + 0.004); ng.gain.setTargetAtTime(0, t0 + 0.01, 0.05); nz.start(t0, Math.random() * 4); nz.stop(t0 + 0.4);
  }
  function rustle(t0, pan) { const nz = ctx.createBufferSource(), hp = F('highpass', 1800), lp = F('lowpass', 6000), g = G(0); nz.buffer = noise; nz.connect(hp); hp.connect(lp); lp.connect(g); place(g, pan, 0.8, 0.3);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.05, t0 + 0.08); for (let i = 1; i < 6; i++) g.gain.linearRampToValueAtTime(0.02 + 0.03 * Math.random(), t0 + 0.08 + i * 0.12); g.gain.linearRampToValueAtTime(0, t0 + 1.4);
    nz.start(t0, Math.random() * 4); nz.stop(t0 + 1.5); }
  function crane(t0, pan) {                        // the cranes' bugle, far up: krooh
    const o = O('sawtooth', 560), v = O('sine', 18), vg = G(25), bp = F('bandpass', 1100, 2), e = G(0);
    v.connect(vg); vg.connect(o.frequency); o.frequency.setValueAtTime(560, t0); o.frequency.linearRampToValueAtTime(500, t0 + 0.5);
    e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(0.016, t0 + 0.05); e.gain.setTargetAtTime(0, t0 + 0.35, 0.08); o.connect(bp); bp.connect(e); place(e, pan, 0.3, 0.9);
    [o, v].forEach(x => { x.start(t0); x.stop(t0 + 1); });
  }
  function peal(t0, base, n, gap) { const tune = [12, 7, 9, 4, 0]; for (let i = 0; i < n; i++) bell(t0 + i * gap, base + tune[i % 5], (i % 2 ? 0.5 : 0.3), 0.05); }   // festive peal, on the pentatonic
  let pealDay = '';
  function feastsAndLife(sc, now) {
    const q = window.__suoni || [], key = S.chapter(Math.floor(now / CH));
    while (q.length) { const e = q.shift(), t = ctx.currentTime + 0.03;
      if (e.k === 'boom') boom(t + e.delay, e.pan, e.big);
      else if (e.k === 'sasso') { plop(t, e.pan, 0.06); piano(t + 0.05, mtof(key.pent(9 + Math.floor(e.x01 * 9.99))), 0.9, e.pan, 8); }   // the lake plays the pentatonic, low on the left, high on the right
      else if (e.k === 'fruscio') rustle(t, e.pan); }
    const ev = sc.ev || {}, cal = sc.cal || {};
    if (ev.pesce && !fired.has('pe' + ev.pesce.id)) { fired.add('pe' + ev.pesce.id); plop(ctx.currentTime + 0.05, ev.pesce.pan, 0.035); }
    if (ev.gru) { const k = 'gr' + ev.gru.id + '_' + Math.floor(now / 9); if (!fired.has(k)) { fired.add(k); for (let i = 0; i < 3; i++) crane(ctx.currentTime + 0.2 + i * (0.6 + Math.random() * 0.5), ev.gru.pan + (Math.random() - 0.5) * 0.3); } }
    if (ev.rondini && Math.random() < 0.05) bird(ctx.currentTime + 0.05, 2, Math.random() * 1.6 - 0.8, 0.02);
    const base = 60 + key.sig;
    if (cal.rocco && ((sc.hr >= 12 && sc.hr < 12.02) || (sc.hr >= 19 && sc.hr < 19.02)) && pealDay !== sc.day + Math.floor(sc.hr)) { pealDay = sc.day + Math.floor(sc.hr); peal(ctx.currentTime + 0.3, base, 40, 0.75); }
    if (cal.ny !== null && cal.ny !== undefined && cal.ny >= 0 && cal.ny < 3 && pealDay !== 'ny' + sc.day) { pealDay = 'ny' + sc.day; peal(ctx.currentTime + 0.2, base, 30, 0.7); }
  }

  /* ── SCHEDULER: every quarter second, look three seconds ahead */
  const fired = new Set();
  let bellDay = '', eveDay = '';
  function tick() {
    if (!on) return;
    const now = realNow(), to = now + 3;
    // music
    if (lastTo < now - 1) lastTo = now;
    notesIn(lastTo, to).forEach(ev => {
      const f = mtof(ev.midi), t0 = Math.max(ctx.currentTime + 0.02, A(ev.t));
      if (ev.L.timbre === 'piano') piano(t0, f, ev.w, ev.L.pan, ev.L.dec); else canna(t0, f, ev.w, ev.L.pan, ev.L.att, ev.L.hold, ev.L.rel);
    });
    chordsIn(lastTo, to).forEach(c => {
      const t0 = Math.max(ctx.currentTime + 0.02, A(c.t)), len = Math.max(20, c.end - c.t);
      c.notes.forEach((m, i) => canna(t0 + i * 1.3, mtof(m), c.w, [-0.45, 0.1, 0.5][i], 7, len - 7, 9, 0.018));
    });
    lastTo = to;
    // nature
    const sc = window.__scena; if (!sc) return;
    natureUpdate(sc);
    const from = Math.max(natLast, now), b0 = Math.floor(from * 4), b1 = Math.floor(to * 4);
    const day = sc.alt > -6, dawn = sc.hr < 11 ? Math.exp(-(((sc.alt - 4) / 6) ** 2)) : 0;
    const season = sc.p < 1 ? 1 : sc.p < 2 ? 0.6 : sc.p < 3 ? 0.3 : 0.18;
    const birdRate = day ? 0.09 * season * (1 + 3.5 * dawn) * (1 - 0.85 * sc.rainI) : 0;
    const crick = sc.p > 0.85 && sc.p < 1.85 && sc.alt < -4 && sc.rainI < 0.1;
    const owlRate = (sc.p > 2.3 || sc.p < 0.4) && sc.alt < -10 ? 1 / 140 : 0;
    for (let b = b0; b < b1; b++) {
      const t = b / 4 + H(b, 1) * 0.25, ct = Math.max(ctx.currentTime + 0.02, A(t));
      if (H(b, 2) < birdRate * 0.25) {
        const sp = sc.p >= 2.3 || sc.p < 0.25 ? (H(b, 3) < 0.6 ? 2 : 0) : Math.floor(H(b, 3) * 4);   // robins and tits sing through the cold months
        bird(ct, sp, H(b, 4) * 1.6 - 0.8, 0.03 + 0.03 * H(b, 5));
      }
      if (crick) for (let c = 0; c < 3; c++) { const per = 2 + c; if ((b + c * 7) % per === 0 && H(b, 20 + c) < 0.8) cricket(ct + c * 0.11, [-0.6, 0.15, 0.7][c]); }
      if (H(b, 6) < owlRate * 0.25) owl(ct, H(b, 7) * 1.2 - 0.6);
      if (sc.rainI > 0) for (let d = 0; d < 4; d++) if (H(b, 30 + d) < sc.rainI * 0.9) drop(ct + d * 0.06, H(b, 40 + d) * 2 - 1);
    }
    natLast = to;
    // the village bells: at noon, and for the Ave Maria half an hour after sunset
    const key = S.chapter(Math.floor(now / CH)), base = 60 + key.sig;
    if (sc.hr >= 12 && sc.hr < 12.02 && bellDay !== sc.day) { bellDay = sc.day; ring(ctx.currentTime + 0.3, base, 18); }
    if (sc.alt < -6 && sc.hr > 15 && sc.hr < 21 && eveDay !== sc.day) { eveDay = sc.day; ring(ctx.currentTime + 0.3, base, 12); }
    // rare events
    const ev = sc.ev || {};
    if (ev.storni && H(Math.floor(now / 3), 50) < 0.5) { const k = 'st' + Math.floor(now / 3); if (!fired.has(k)) { fired.add(k); wings(ctx.currentTime + 0.1, ev.storni.pan || -0.4, 0.03 * ev.storni.a); } }
    if (ev.airone && !fired.has('ai' + ev.airone.id)) { fired.add('ai' + ev.airone.id); heron(ctx.currentTime + 0.4, ev.airone.pan); }
    if (ev.meteora && !fired.has('me' + ev.meteora.id)) { fired.add('me' + ev.meteora.id); glass(ctx.currentTime + 0.05, mtof(key.pent(16 + Math.floor(H(ev.meteora.id, 9) * 4))), 0.8, ev.meteora.pan); }
    if (ev.arcobaleno && !fired.has('ar' + ev.arcobaleno.id)) { fired.add('ar' + ev.arcobaleno.id);
      S.chordAt(Math.floor(now / CH), now).notes.slice(1).forEach((m, i) => canna(ctx.currentTime + 0.5 + i * 2, mtof(m + 12), 1, [-0.5, 0, 0.5][i], 6, 10, 9, 0.04)); }
    feastsAndLife(sc, now);
    if (fired.size > 300) fired.clear();
  }
  function ring(t0, base, n) {
    const tune = [0, 7, 12, 7];   // tonic and fifth: both live in every pentatonic of the score
    for (let i = 0; i < n; i++) bell(t0 + i * 2.6 + (i % 2) * 0.3, base + tune[i % 4], i % 2 ? 0.55 : 0.4, 0.06);
  }

  /* phones: a silent HTML audio loop puts the page in "playback" mode, so it plays with the ringer off and the screen locked
     (the same trick as lunazione) */
  let quiet = null;
  function silence() {
    const n = 8000, buf = new ArrayBuffer(44 + n), v = new DataView(buf), w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }
  async function start() {
    if (on) return;
    /* everything that needs the tap happens first, before any heavy work */
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
    const resumed = ctx.resume().catch(() => {});
    try { quiet = quiet || new Audio(silence()); quiet.loop = true; quiet.setAttribute('playsinline', ''); quiet.play().catch(() => {}); } catch (e) {}
    if ('mediaSession' in navigator) try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'castagno', artist: 'un lago campano, sempre in onda' });
      navigator.mediaSession.setActionHandler('pause', () => { stop(); window.dispatchEvent(new Event('castagno-suono')); });
      navigator.mediaSession.setActionHandler('play', () => { start(); window.dispatchEvent(new Event('castagno-suono')); });
      navigator.mediaSession.playbackState = 'playing';
    } catch (e) {}
    if (!master) build();
    await resumed;
    off = realNow() - ctx.currentTime; lastTo = realNow() + 0.5; natLast = 0; on = true;
    master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(master.gain.value, ctx.currentTime); master.gain.linearRampToValueAtTime(1, ctx.currentTime + 4);
    tick(); timer = setInterval(tick, 250);
  }
  function stop() {
    if (!on) return; on = false; clearInterval(timer);
    try { quiet && quiet.pause(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'; } catch (e) {}
    master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(master.gain.value, ctx.currentTime); master.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.5);
    setTimeout(() => { if (!on) ctx.suspend(); }, 1700);
  }
  /* back from the background, or after a phone call: wake the context again */
  document.addEventListener('visibilitychange', () => { if (!document.hidden && on && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); });
  /* render a stretch offline, with a fixed scene: for tests and previews without a speaker */
  async function renderOffline(w0, secs, sc) {
    const saved = [ctx, on, off, master, musicBus, natBus, revIn, musicWet, natWet, noise, nat], sr = 44100;
    ctx = new OfflineAudioContext(2, sr * secs, sr); build(); off = w0; master.gain.value = 1;
    notesIn(w0, w0 + secs).forEach(ev => { const f = mtof(ev.midi), t0 = Math.max(0.02, A(ev.t));
      if (ev.L.timbre === 'piano') piano(t0, f, ev.w, ev.L.pan, ev.L.dec); else canna(t0, f, ev.w, ev.L.pan, ev.L.att, ev.L.hold, ev.L.rel); });
    chordsIn(w0 - 110, w0 + secs).forEach(c => { const t0 = Math.max(0.02, A(c.t)), len = Math.max(20, c.end - Math.max(c.t, w0));
      c.notes.forEach((m, i) => canna(t0 + i * 1.3, mtof(m), c.w, [-0.45, 0.1, 0.5][i], 7, len - 7, 9, 0.018)); });
    natureUpdate(sc);
    const day = sc.alt > -6, dawn = sc.hr < 11 ? Math.exp(-(((sc.alt - 4) / 6) ** 2)) : 0, season = sc.p < 1 ? 1 : sc.p < 2 ? 0.6 : sc.p < 3 ? 0.3 : 0.18;
    const birdRate = day ? 0.09 * season * (1 + 3.5 * dawn) * (1 - 0.85 * sc.rainI) : 0, crick = sc.p > 0.85 && sc.p < 1.85 && sc.alt < -4 && sc.rainI < 0.1;
    const owlRate = (sc.p > 2.3 || sc.p < 0.4) && sc.alt < -10 ? 1 / 140 : 0;
    for (let b = Math.floor(w0 * 4); b < Math.floor((w0 + secs - 4) * 4); b++) {
      const ct = A(b / 4 + H(b, 1) * 0.25);
      if (H(b, 2) < birdRate * 0.25) bird(ct, sc.p >= 2.3 || sc.p < 0.25 ? (H(b, 3) < 0.6 ? 2 : 0) : Math.floor(H(b, 3) * 4), H(b, 4) * 1.6 - 0.8, 0.03 + 0.03 * H(b, 5));
      if (crick) for (let c = 0; c < 3; c++) { if ((b + c * 7) % (2 + c) === 0 && H(b, 20 + c) < 0.8) cricket(ct + c * 0.11, [-0.6, 0.15, 0.7][c]); }
      if (H(b, 6) < owlRate * 0.25) owl(ct, 0.3);
    }
    if (sc.bells) ring(2, 60 + S.chapter(Math.floor(w0 / CH)).sig, 10);
    const buf = await ctx.startRendering();
    [ctx, on, off, master, musicBus, natBus, revIn, musicWet, natWet, noise, nat] = saved;
    return buf;
  }
  /* render a stretch of the music offline (tests, and to check the sound without a speaker) */
  function chapterNow() { const t = realNow(), k = Math.floor(t / CH), c = S.chapter(k); return { k, key: c.key, mode: c.mode, chord: S.chordAt(k, t).roman, tapes: tapes(k).map(L => L.timbre + ' ' + L.P + 's') }; }
  return { start, stop, toggle: () => (on ? stop() : start()), isOn: () => on, chapterNow, notesIn, renderOffline, SLOT, LEV };
})();
