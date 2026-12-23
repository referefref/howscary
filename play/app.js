// HOW SCARY in a web browser: the page's side (switch/front/web_main.c is the program's side).
// Loads the game (howscary.wasm, with a bar), the voices (voice.pak, fetched alongside), starts on the first touch,
// click or key (browsers only allow sound after one), runs 60 frames a second, plays the sound with Web Audio, reads
// the touch buttons, the keyboard and game pads, and keeps the save in this browser.
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const canvas = $('screen'), ctx2d = canvas.getContext('2d', { alpha: false });
  const overlay = $('overlay'), ovText = $('ovText'), ovSub = $('ovSub'), bar = $('bar');
  const SAVE_KEY = 'howscary.srm.v1', MUTE_KEY = 'howscary.mute';
  const FRAME_MS = 1000 / 60;

  // ------------------------------------------------------------------ the buttons: Switch names -> Mega Drive bits
  // (switch/front/switch_main.c read_pad: Y = A, B = B, A = C, L/ZL = X, X = Y, R/ZR = Z, + = START, - = MODE)
  const BIT = { UP: 0x1, DOWN: 0x2, LEFT: 0x4, RIGHT: 0x8, Y: 0x40, B: 0x10, A: 0x20, L: 0x400, X: 0x200, R: 0x100, PLUS: 0x80, MINUS: 0x800 };

  const HS = window.HS = { frames: 0, started: false, audio: 'none', underruns: 0, audioErrors: [], voice: 'loading', pads: [0, 0] };

  // ------------------------------------------------------------------ loading: the program and the voices
  let wasmLoaded = 0, wasmTotal = 1, voiceLoaded = 0, voiceTotal = 1, voiceDone = false, runtimeReady = false;
  let voiceBytes = null;
  function showBar() {
    const p = Math.min(1, wasmLoaded / wasmTotal);
    bar.style.width = (p * 100).toFixed(1) + '%';
    const vf = $('voiceFill');
    if (vf) vf.style.width = (Math.min(1, voiceLoaded / voiceTotal) * 100).toFixed(1) + '%';
  }
  async function fetchWithProgress(url, onTotal, onChunk) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + ': ' + r.status);
    const total = +r.headers.get('Content-Length') || 0;
    onTotal(total);
    if (!r.body || !r.body.getReader) { const b = new Uint8Array(await r.arrayBuffer()); onChunk(b.length); return b; }
    const reader = r.body.getReader();
    const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length; onChunk(value.length);
    }
    const out = new Uint8Array(got); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  function loadProgram() {
    return fetchWithProgress('howscary.wasm', (t) => { wasmTotal = t || 13e6; }, (n) => { wasmLoaded += n; showBar(); })
      .then((bytes) => new Promise((resolve, reject) => {
        window.Module = {
          wasmBinary: bytes.buffer,
          noInitialRun: true,
          print: (s) => console.log(s),
          printErr: (s) => console.warn(s),
          onRuntimeInitialized: resolve,
          onAbort: (w) => { reject(new Error('abort: ' + w)); showError('The game stopped: ' + w); },
          hsPresent, hsSave, hsLoad, hsWaitFrame,
        };
        const s = document.createElement('script');
        s.src = 'howscary.js'; s.onerror = () => reject(new Error('howscary.js'));
        document.body.appendChild(s);
      }));
  }
  function loadVoices() {
    $('voiceBar').hidden = false;
    return fetchWithProgress('voice.pak', (t) => { voiceTotal = t || 18e6; }, (n) => { voiceLoaded += n; showBar(); })
      .then((b) => { voiceBytes = b; voiceDone = true; attachVoices(); })
      .catch((e) => { HS.voice = 'none (' + e.message + ')'; $('voiceBar').hidden = true; });
  }
  function attachVoices() {
    if (!voiceDone || !runtimeReady || !voiceBytes) return;
    const M = window.Module;
    const p = M._malloc(voiceBytes.length);
    if (!p) { HS.voice = 'no memory'; return; }
    M.HEAPU8.set(voiceBytes, p);
    const ok = M._web_voice_attach(p, voiceBytes.length);
    HS.voice = ok ? 'ready' : 'bad pack';
    if (!ok) M._free(p);
    voiceBytes = null;
    $('voiceBar').hidden = true;
  }
  function showError(msg) {
    overlay.classList.remove('gone', 'ready');
    ovText.textContent = 'OH NO';
    ovSub.textContent = msg;
  }

  // ------------------------------------------------------------------ the picture
  function hsPresent(ptr, w, h) {
    const M = window.Module;
    if (canvas.width !== w) canvas.width = w;       // (the room's sides came or went)
    const img = new ImageData(new Uint8ClampedArray(M.HEAPU8.buffer, ptr, w * h * 4), w, h);
    ctx2d.putImageData(img, 0, 0);
    drawBoard();
    if (HS.frames++ === 0) fitScreen();             // (the program runs: it can be told how wide the picture may be)
    // (the speed: ms of the game's work per frame, the last second's average and most)
    const t = performance.now(), wk = t - resumeT;
    resumeT = t;
    workSum += wk; if (wk > workMax) workMax = wk;
    if (++workN === 60) { HS.workAvg = +(workSum / 60).toFixed(2); HS.workMax = +workMax.toFixed(2); workSum = workMax = workN = 0; }
  }
  const SIDE_MAX = 39.2;            // (126 of the board's 720 lines' pixels, in the game's: 224 / 720)
  let side = 0;
  // (stage CB) the adventurer's board: its two sides, 160 x 720 each, painted by the game (web_board); they are put on the page
  // again only when something on them has changed. Shown whole or not at all: never a board cut off in the middle of a thing
  const boardL = $('boardL'), boardR = $('boardR'), bl2d = boardL.getContext('2d', { alpha: false }), br2d = boardR.getContext('2d', { alpha: false });
  let boardVer = -1, boardOn = false;
  const hasBoard = () => runtimeReady && window.Module._web_board && window.Module._web_board(0) !== 0;
  function drawBoard() {
    if (!boardOn) return;
    const M = window.Module, v = M._web_board_ver();
    if (v === boardVer) return;
    boardVer = v;
    const side1 = (k) => new ImageData(new Uint8ClampedArray(M.HEAPU8.buffer, M._web_board(k), 160 * 720 * 4), 160, 720);
    bl2d.putImageData(side1(0), boardL.width - 160, 0);
    br2d.putImageData(side1(1), 0, 0);
  }
  function fitBoard(W, s) {         // (s: the page's pixels a game pixel; W: the room there is)
    const k = 224 * s / 720, room = Math.floor((W - 320 * s) / 2 / k + 0.5), w = Math.min(160, room);
    boardOn = hasBoard() && w >= 122;
    boardL.hidden = boardR.hidden = !boardOn;
    if (!boardOn) return;
    for (const c of [boardL, boardR]) {
      if (c.width !== w) c.width = w;
      c.style.width = Math.floor(w * k) + 'px'; c.style.height = Math.floor(224 * s) + 'px';
    }
    boardVer = -1;
    drawBoard();
  }
  // the canvas's size on the page: whole device pixels per game pixel when that fills most of the space
  function fitScreen() {
    const area = $('screenArea'), shell = $('shell');
    // (a wide window: the body only as tall as the screen needs, like a real handheld; phones fill the screen)
    if (innerWidth > innerHeight) {
      shell.style.height = '';
      const sideW = $('dpad').closest('.side').clientWidth;
      const chrome = shell.clientHeight - area.clientHeight;
      const s = Math.min(area.clientWidth / (320 + 2 * SIDE_MAX), area.clientHeight / 224);
      const want = Math.max(Math.ceil(224 * s + chrome), Math.ceil(sideW * 1.7));
      if (want < shell.clientHeight * 0.88) shell.style.height = want + 'px';
    } else shell.style.height = '';
    const W = area.clientWidth, H = area.clientHeight;
    if (!W || !H) return;
    // (stage WX: where there is room beside the game's picture the room goes on, up to a 16:9 screen, as on the Switch)
    side = Math.max(0, Math.min(SIDE_MAX, (W * 224 / H - 320) / 2));
    if (side < 8) side = 0;
    if (!hasBoard()) side = Math.floor(side);
    // (stage CB: the board needs all of its width or it is not there; the canvas itself is then only the game's 320)
    const board = hasBoard();
    // (a phone held sideways: the picture a touch smaller, so that the whole board fits)
    if (board) side = side >= 31 ? SIDE_MAX : 0;
    const pw = 320 + 2 * side;
    if (runtimeReady) window.Module._web_set_sides(board ? 0 : Math.floor(side));
    const fit = Math.min(W / pw, H / 224);
    const dpr = window.devicePixelRatio || 1;
    const whole = Math.floor(fit * dpr) / dpr;
    const s = whole >= 1 / dpr && whole >= fit * 0.9 ? whole : fit;
    canvas.style.width = Math.floor((board ? 320 : pw) * s) + 'px';
    canvas.style.height = Math.floor(224 * s) + 'px';
    fitBoard(W, s);
  }
  window.addEventListener('resize', fitScreen);
  if (window.ResizeObserver) new ResizeObserver(fitScreen).observe($('screenArea'));

  // ------------------------------------------------------------------ the clock: 60 game frames a second
  let waiter = null, acc = 0, lastT = 0, catchUp = 0, resumeT = 0, workSum = 0, workMax = 0, workN = 0;
  function hsWaitFrame() {
    // (a slow screen, 30 Hz or a busy phone: one more frame straight away to catch up, at most one per refresh)
    if (acc >= FRAME_MS - 2 && catchUp < 1) { acc -= FRAME_MS; catchUp++; resumeT = performance.now(); return Promise.resolve(); }
    return new Promise((r) => { waiter = r; });
  }
  function tick(t) {
    requestAnimationFrame(tick);
    const dt = lastT ? t - lastT : FRAME_MS;
    lastT = t;
    acc += Math.min(dt, 100);
    if (acc > FRAME_MS * 3) acc = FRAME_MS * 3;
    catchUp = 0;
    if (menuOpen) { acc = 0; return; }       // (the menu pauses the game and its sound)
    pollPads();
    if (waiter && acc >= FRAME_MS - 2) {
      acc -= FRAME_MS;
      const r = waiter; waiter = null; resumeT = performance.now(); r();
    }
    pumpAudio();
  }

  // ------------------------------------------------------------------ the sound
  // The program makes the sound when asked (web_audio_pull: the Mega Drive's chips, at 48 kHz). With an AudioWorklet
  // (https) a worklet plays it from a queue; on plain http (no worklets there) a ScriptProcessor does.
  let actx = null, node = null, mode = 'none', muted = localStorage.getItem(MUTE_KEY) === '1';
  let gain = null, outRate = 48000, step = 1, rsFrac = 0, rsPrevL = 0, rsPrevR = 0;
  let writeHead = 0;                          // (worklet: output samples sent, on the AudioContext's clock)
  let ring = null, ringR = 0, ringW = 0;     // (ScriptProcessor: the queue here)
  const RING = 16384;
  function pullOut(m) {
    // m stereo samples at the output rate (interleaved Float32), resampled from 48 kHz if need be
    const M = window.Module;
    const out = new Float32Array(m * 2);
    if (step === 1) {
      let done = 0;
      while (done < m) {
        const n = Math.min(4096, m - done);
        const p = M._web_audio_pull(n) >> 1;
        const H = M.HEAP16;
        for (let i = 0; i < n * 2; i++) out[done * 2 + i] = H[p + i] / 32768;
        done += n;
      }
      return out;
    }
    const k = Math.floor(rsFrac + m * step);
    const src = new Float32Array((k + 1) * 2);
    src[0] = rsPrevL; src[1] = rsPrevR;
    let done = 0;
    while (done < k) {
      const n = Math.min(4096, k - done);
      const p = M._web_audio_pull(n) >> 1;
      const H = M.HEAP16;
      for (let i = 0; i < n * 2; i++) src[2 + done * 2 + i] = H[p + i] / 32768;
      done += n;
    }
    let pos = rsFrac;
    for (let i = 0; i < m; i++, pos += step) {
      let i0 = Math.floor(pos); const f = pos - i0;
      let i1 = i0 + 1; if (i1 > k) i1 = k; if (i0 > k) i0 = k;
      out[2 * i] = src[2 * i0] + (src[2 * i1] - src[2 * i0]) * f;
      out[2 * i + 1] = src[2 * i0 + 1] + (src[2 * i1 + 1] - src[2 * i0 + 1]) * f;
    }
    rsFrac = rsFrac + m * step - k;
    rsPrevL = src[2 * k]; rsPrevR = src[2 * k + 1];
    return out;
  }
  function pumpAudio() {
    if (!HS.started || !actx || actx.state !== 'running') return;
    if (mode === 'worklet') {
      const play = actx.currentTime * outRate;
      if (writeHead < play) writeHead = play;
      const target = play + outRate * 0.08;                   // (80 ms queued)
      const need = Math.floor(target - writeHead);
      if (need >= 128) {
        const d = pullOut(need);
        node.port.postMessage(d, [d.buffer]);
        writeHead += need;
      }
    } else if (mode === 'sp') {
      spFill(spTarget);
    }
  }
  let spTarget = 4096;
  function spFill(target) {
    const fill = (ringW - ringR + RING) % RING;
    const need = Math.min(target - fill, RING - 1 - fill);
    if (need <= 0) return;
    const d = pullOut(need);
    for (let i = 0; i < need; i++) { ring[2 * ringW] = d[2 * i]; ring[2 * ringW + 1] = d[2 * i + 1]; ringW = (ringW + 1) % RING; }
  }
  function startAudio() {
    if (actx) { resumeAudio(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { HS.audio = 'unsupported'; return; }
    try { actx = new AC({ sampleRate: 48000, latencyHint: 'interactive' }); }
    catch (e) { try { actx = new AC(); } catch (e2) { HS.audioErrors.push(String(e2)); return; } }
    outRate = actx.sampleRate; step = 48000 / outRate;
    gain = actx.createGain(); gain.gain.value = muted ? 0 : 1; gain.connect(actx.destination);
    // (iOS: a moment of silence started inside the touch unlocks the sound)
    try { const b = actx.createBuffer(1, 1, outRate); const s = actx.createBufferSource(); s.buffer = b; s.connect(actx.destination); s.start(0); } catch (e) {}
    resumeAudio();
    actx.onstatechange = () => { HS.audioState = actx.state; };
    const useSP = () => {
      const size = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) ? 2048 : 1024;
      spTarget = size * 2 + 1024;
      ring = new Float32Array(RING * 2);
      node = actx.createScriptProcessor(size, 0, 2);
      node.onaudioprocess = (e) => {
        const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1), n = L.length;
        if ((ringW - ringR + RING) % RING < n && HS.started) spFill(n + 512);    // (the page was busy: make it now)
        for (let i = 0; i < n; i++) {
          if (ringR === ringW) { L[i] = R[i] = 0; if (i === 0) HS.underruns++; continue; }
          L[i] = ring[2 * ringR]; R[i] = ring[2 * ringR + 1]; ringR = (ringR + 1) % RING;
        }
      };
      node.connect(gain);
      mode = HS.audio = 'sp';
    };
    if (actx.audioWorklet && window.isSecureContext) {
      actx.audioWorklet.addModule('audio-worklet.js').then(() => {
        node = new AudioWorkletNode(actx, 'hs-out', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        node.port.onmessage = (e) => { if (e.data && e.data.under) HS.underruns = e.data.under; };
        node.connect(gain);
        writeHead = actx.currentTime * outRate;
        mode = HS.audio = 'worklet';
      }).catch((e) => { HS.audioErrors.push('worklet: ' + e); useSP(); });
    } else useSP();
  }
  function resumeAudio() {
    // (a promise that can fail: no sound device, or not inside a touch on iOS; the next touch tries again)
    if (!actx || actx.state === 'running') return;
    try { const p = actx.resume(); if (p && p.catch) p.catch((e) => { HS.audioErrors.push('resume: ' + (e && e.message || e)); }); } catch (e) {}
  }
  function setMuted(m) {
    muted = m;
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    $('btnSound').classList.toggle('muted', m);
    if (gain) gain.gain.value = m ? 0 : 1;
  }
  document.addEventListener('visibilitychange', () => {
    if (!actx) return;
    if (document.hidden) { actx.suspend(); flushSave(); }
    else if (HS.started && !menuOpen) resumeAudio();
  });

  // ------------------------------------------------------------------ the save (localStorage, the 64 KB image)
  let pendingSave = null;
  function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function hsSave(ptr, n) {
    pendingSave = window.Module.HEAPU8.slice(ptr, ptr + n);
    flushSave();
  }
  function flushSave() {
    if (!pendingSave) return;
    try { localStorage.setItem(SAVE_KEY, b64(pendingSave)); HS.saved = (HS.saved || 0) + 1; pendingSave = null; }
    catch (e) { HS.saveError = String(e); }
  }
  function hsLoad(ptr, n) {
    const s = localStorage.getItem(SAVE_KEY);
    if (!s) return;
    try { const u = unb64(s); if (u.length === n) { window.Module.HEAPU8.set(u, ptr); HS.loadedSave = true; } } catch (e) {}
  }
  window.addEventListener('pagehide', flushSave);

  // ------------------------------------------------------------------ touch: the d-pad, the face buttons, the rest
  const dpadEl = $('dpad'), faceEl = document.querySelector('.face');
  const btnEls = {};
  document.querySelectorAll('[data-btn]').forEach((el) => { btnEls[el.dataset.btn] = el; });
  const pointers = new Map();     // id -> { zone: 'dpad' | 'face' | 'btn', x, y, name }
  let touchBits = 0, keyBits = 0, padBits0 = 0, padBits1 = 0, lastSent0 = -1, lastSent1 = -1;
  function dpadBits(x, y) {
    const r = dpadEl.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
    if (d < r.width * 0.12) return 0;
    const a = Math.atan2(dy, dx) * 180 / Math.PI;     // 0 = right, 90 = down
    const sector = Math.round(a / 45);                  // (eight directions, 45 degrees each)
    const S = { 0: BIT.RIGHT, 1: BIT.RIGHT | BIT.DOWN, 2: BIT.DOWN, 3: BIT.DOWN | BIT.LEFT, 4: BIT.LEFT, '-4': BIT.LEFT,
      '-3': BIT.UP | BIT.LEFT, '-2': BIT.UP, '-1': BIT.UP | BIT.RIGHT };
    return S[sector] || 0;
  }
  function faceBits(x, y) {
    let best = null, bestD = 1e9, bits = 0;
    for (const name of ['X', 'A', 'B', 'Y']) {
      const r = btnEls[name].getBoundingClientRect();
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
      if (d < r.width * 0.56) bits |= BIT[name];          // (between two buttons: both, as a thumb would)
      if (d < bestD) { bestD = d; best = name; }
    }
    if (!bits && best && bestD < btnEls[best].getBoundingClientRect().width * 1.1) bits = BIT[best];
    return bits;
  }
  function zoneAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    if (el.closest('.dpad-well')) return { zone: 'dpad' };
    if (el.closest('.face')) return { zone: 'face' };
    const b = el.closest('[data-btn]');
    if (b) return { zone: 'btn', name: b.dataset.btn };
    return null;
  }
  function recomputeTouch() {
    let bits = 0;
    for (const p of pointers.values()) {
      if (p.zone === 'dpad') bits |= dpadBits(p.x, p.y);
      else if (p.zone === 'face') bits |= faceBits(p.x, p.y);
      else if (p.zone === 'btn' && p.name) bits |= BIT[p.name];
    }
    if (bits & ~touchBits && navigator.vibrate) { try { navigator.vibrate(8); } catch (e) {} }
    touchBits = bits;
    sendPads();
  }
  function onDown(e) {
    if (e.target.closest('.menu, .tool, .overlay')) return;
    const z = zoneAt(e.clientX, e.clientY);
    if (!z) return;
    e.preventDefault();
    if (!HS.started) begin(); else resumeAudio();
    pointers.set(e.pointerId, { zone: z.zone, name: z.name, x: e.clientX, y: e.clientY });
    recomputeTouch();
  }
  function onMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    p.x = e.clientX; p.y = e.clientY;
    if (p.zone === 'btn') {             // (a finger sliding off a small button onto another)
      const z = zoneAt(p.x, p.y);
      p.name = z && z.zone === 'btn' ? z.name : (z && (z.zone === 'dpad' || z.zone === 'face') ? (p.zone = z.zone, null) : null);
    }
    recomputeTouch();
  }
  function onUp(e) { if (pointers.delete(e.pointerId)) recomputeTouch(); }
  const shell = $('shell');
  shell.addEventListener('pointerdown', onDown, { passive: false });
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('blur', () => { pointers.clear(); keyBits = 0; recomputeTouch(); });
  // no page scroll, zoom or long-press menus
  const stop = (e) => { if (!e.target.closest('.menu-card')) e.preventDefault(); };
  document.addEventListener('touchmove', stop, { passive: false });
  document.addEventListener('touchstart', (e) => { if (e.touches.length > 1 && !e.target.closest('.menu-card')) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  // ------------------------------------------------------------------ the keyboard
  const KEYS = {
    ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
    KeyY: 'Y', KeyJ: 'Y', KeyB: 'B', KeyK: 'B', KeyZ: 'B', KeyA: 'A', KeyL: 'A', Space: 'A', KeyX: 'X', KeyI: 'X',
    KeyQ: 'L', KeyR: 'R', KeyW: 'R', KeyE: 'R', Enter: 'PLUS', NumpadEnter: 'PLUS', ShiftLeft: 'MINUS', ShiftRight: 'MINUS', Backspace: 'MINUS',
  };
  function onKey(e, down) {
    if (!$('menu').hidden) { if (down && e.code === 'Escape') closeMenu(); return; }
    const name = KEYS[e.code];
    if (!name) return;
    e.preventDefault();
    if (down && !HS.started) { begin(); return; }
    if (down) keyBits |= BIT[name]; else keyBits &= ~BIT[name];
    sendPads();
  }
  window.addEventListener('keydown', (e) => onKey(e, true));
  window.addEventListener('keyup', (e) => onKey(e, false));

  // ------------------------------------------------------------------ game pads (the standard layout, by position)
  function readPad(gp) {
    if (!gp || !gp.connected) return 0;
    const b = (i) => gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5);
    let bits = 0;
    if (b(0)) bits |= BIT.B;            // bottom
    if (b(1)) bits |= BIT.A;            // right
    if (b(2)) bits |= BIT.Y;            // left
    if (b(3)) bits |= BIT.X;            // top
    if (b(4) || b(6)) bits |= BIT.L;
    if (b(5) || b(7)) bits |= BIT.R;
    if (b(8)) bits |= BIT.MINUS;
    if (b(9)) bits |= BIT.PLUS;
    if (b(12)) bits |= BIT.UP;
    if (b(13)) bits |= BIT.DOWN;
    if (b(14)) bits |= BIT.LEFT;
    if (b(15)) bits |= BIT.RIGHT;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    if (ax < -0.5) bits |= BIT.LEFT; if (ax > 0.5) bits |= BIT.RIGHT;
    if (ay < -0.5) bits |= BIT.UP; if (ay > 0.5) bits |= BIT.DOWN;
    return bits;
  }
  function pollPads() {
    if (!navigator.getGamepads) return;
    let list = [];
    try { list = Array.from(navigator.getGamepads() || []).filter((g) => g && g.connected); } catch (e) { return; }   // (some browsers: https only)
    const a = readPad(list[0]), b = readPad(list[1]);
    if (a && !HS.started) begin();
    if (a !== padBits0 || b !== padBits1) { padBits0 = a; padBits1 = b; sendPads(); }
  }

  function sendPads() {
    const p0 = touchBits | keyBits | padBits0, p1 = padBits1;
    HS.pads[0] = p0; HS.pads[1] = p1;
    // the buttons on the shell show what is held (the keyboard and the pad too)
    for (const name in btnEls) btnEls[name].classList.toggle('on', !!(p0 & BIT[name]));
    dpadEl.classList.toggle('p-up', !!(p0 & BIT.UP)); dpadEl.classList.toggle('p-down', !!(p0 & BIT.DOWN));
    dpadEl.classList.toggle('p-left', !!(p0 & BIT.LEFT)); dpadEl.classList.toggle('p-right', !!(p0 & BIT.RIGHT));
    if (!runtimeReady) return;
    if (p0 !== lastSent0) { window.Module._web_set_pad(0, p0); lastSent0 = p0; }
    if (p1 !== lastSent1) { window.Module._web_set_pad(1, p1); lastSent1 = p1; }
  }
  // (for tests: press a button by its Switch name for some frames)
  HS.press = (name, ms) => { keyBits |= BIT[name]; sendPads(); setTimeout(() => { keyBits &= ~BIT[name]; sendPads(); }, ms || 150); };

  // ------------------------------------------------------------------ start
  function begin() {
    if (HS.started || !runtimeReady) return;
    HS.started = true;
    startAudio();
    overlay.classList.add('gone');
    $('led').classList.add('on');
    lastSent0 = lastSent1 = -1;
    sendPads();
    try { window.Module.callMain([]); } catch (e) { if (e !== 'unwind') { console.error(e); showError(String(e)); } }
  }
  overlay.addEventListener('pointerdown', (e) => { e.preventDefault(); begin(); });

  // ------------------------------------------------------------------ the tool buttons and the menu
  $('btnSound').classList.toggle('muted', muted);
  $('btnSound').addEventListener('click', () => { setMuted(!muted); if (HS.started) startAudio(); });
  const fsEl = document.documentElement;
  const canFull = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
  if (!canFull) $('btnFull').style.display = 'none';
  $('btnFull').addEventListener('click', () => {
    const inFull = document.fullscreenElement || document.webkitFullscreenElement;
    if (inFull) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (fsEl.requestFullscreen ? fsEl.requestFullscreen({ navigationUI: 'hide' }) : fsEl.webkitRequestFullscreen());
  });
  document.addEventListener('fullscreenchange', fitScreen);
  let menuOpen = false;
  function openMenu() {
    $('menu').hidden = false;
    menuOpen = true;
    pointers.clear(); keyBits = 0; recomputeTouch();
    if (actx && actx.state === 'running') actx.suspend();
  }
  function closeMenu() { $('menu').hidden = true; menuOpen = false; if (HS.started) startAudio(); }
  $('btnMenu').addEventListener('click', openMenu);
  $('mClose').addEventListener('click', closeMenu);
  $('menu').addEventListener('pointerdown', (e) => { if (e.target === $('menu')) closeMenu(); });
  $('mSaveOut').addEventListener('click', () => {
    flushSave();
    const s = localStorage.getItem(SAVE_KEY);
    let data = s ? unb64(s) : null;
    if (!data && runtimeReady) { const M = window.Module, p = M._web_sram(); data = M.HEAPU8.slice(p, p + M._web_sram_size()); }
    if (!data) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
    a.download = 'howscary.srm';
    document.body.appendChild(a); a.click(); a.remove();
  });
  $('mSaveIn').addEventListener('click', () => $('mFile').click());
  $('mFile').addEventListener('change', async () => {
    const f = $('mFile').files[0];
    if (!f) return;
    const u = new Uint8Array(await f.arrayBuffer());
    if (u.length !== 65536) { alert('That is not a HOW SCARY save (it must be 64 KB).'); return; }
    if (!confirm('Replace the save in this browser with this one? The game restarts.')) return;
    localStorage.setItem(SAVE_KEY, b64(u));
    pendingSave = null;
    location.reload();
  });

  // ------------------------------------------------------------------ go
  fitScreen();
  showBar();
  requestAnimationFrame(tick);
  loadVoices();
  loadProgram().then(() => {
    runtimeReady = true;
    attachVoices();
    $('menuVer').textContent = 'build ' + window.Module.UTF8ToString(window.Module._web_info()) + ' (web)';
    overlay.classList.add('ready');
    ovText.textContent = matchMedia('(pointer: coarse)').matches ? 'TOUCH TO PLAY' : 'CLICK OR PRESS A KEY';
    ovSub.textContent = HS.voice === 'ready' ? '' : 'the voices are still loading (they join in when ready)';
    fitScreen();
  }).catch((e) => showError(String(e.message || e)));
})();
