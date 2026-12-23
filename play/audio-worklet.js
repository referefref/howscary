// HOW SCARY in a web browser: the sound's last step (https only: browsers allow worklets on secure pages). The page
// (app.js) sends the game's sound in pieces (interleaved stereo Float32); this plays them in order, silence if none.
class HsOut extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 48000;                      // (one second, stereo frames)
    this.buf = new Float32Array(this.size * 2);
    this.r = 0; this.n = 0; this.under = 0; this.started = false; this.calls = 0;
    this.port.onmessage = (e) => {
      const d = e.data, m = d.length >> 1;
      for (let i = 0; i < m; i++) {
        if (this.n === this.size) { this.r = (this.r + 1) % this.size; this.n--; }   // (too much: drop the oldest)
        const w = (this.r + this.n) % this.size;
        this.buf[2 * w] = d[2 * i]; this.buf[2 * w + 1] = d[2 * i + 1];
        this.n++;
      }
      this.started = true;
    };
  }
  process(inputs, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0];
    let short = false;
    for (let i = 0; i < L.length; i++) {
      if (this.n === 0) { L[i] = R[i] = 0; short = true; continue; }
      L[i] = this.buf[2 * this.r]; R[i] = this.buf[2 * this.r + 1];
      this.r = (this.r + 1) % this.size; this.n--;
    }
    if (short && this.started) this.under++;
    if (++this.calls % 64 === 0) this.port.postMessage({ under: this.under, fill: this.n });
    return true;
  }
}
registerProcessor('hs-out', HsOut);
