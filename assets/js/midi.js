// MIDI playback (Tone.js) + piano-roll drawing. Loaded only when a MIDI track plays.
let libs;
async function load() {
  if (!libs) {
    const [Tone, MidiMod] = await Promise.all([
      import('https://cdn.jsdelivr.net/npm/tone@15.0.4/+esm'),
      import('https://cdn.jsdelivr.net/npm/@tonejs/midi@2.0.28/+esm'),
    ]);
    libs = { Tone, Midi: MidiMod.Midi || MidiMod.default?.Midi || MidiMod.default };
  }
  return libs;
}

export async function parseMidi(url) {
  const { Midi } = await load();
  const buf = await (await fetch(url)).arrayBuffer();
  const midi = new Midi(buf);
  const notes = [];
  midi.tracks.forEach((tr) => {
    const drum = tr.channel === 9 || tr.instrument?.percussion;
    tr.notes.forEach((n) => notes.push({ time: n.time, dur: Math.max(n.duration, 0.03), midi: n.midi, vel: n.velocity, drum }));
  });
  notes.sort((a, b) => a.time - b.time);
  const duration = Math.max(midi.duration, notes.length ? notes[notes.length - 1].time + notes[notes.length - 1].dur : 0);
  return { notes, duration, name: midi.name };
}

export class MidiPlayer {
  constructor() { this.data = null; this.part = null; this.playing = false; }
  async load(url) {
    const { Tone } = await load();
    this.Tone = Tone;
    this.stop();
    this.data = await parseMidi(url);
    if (!this.synth) {
      this.vol = new Tone.Volume(-8).toDestination();
      this.synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.005, decay: 0.25, sustain: 0.35, release: 0.6 },
      }).connect(this.vol);
      this.synth.maxPolyphony = 48;
      this.kick = new Tone.MembraneSynth({ octaves: 6, pitchDecay: 0.03 }).connect(this.vol);
      this.hat = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.07, sustain: 0 } }).connect(this.vol);
    }
    const T = Tone.getTransport();
    T.cancel(); T.seconds = 0;
    this.part = new Tone.Part((time, n) => {
      if (n.drum) {
        if (n.midi <= 40) this.kick.triggerAttackRelease('C1', 0.15, time, n.vel);
        else this.hat.triggerAttackRelease(0.05, time, n.vel * 0.6);
      } else {
        this.synth.triggerAttackRelease(Tone.Frequency(n.midi, 'midi').toFrequency(), n.dur, time, n.vel);
      }
    }, this.data.notes.map((n) => [n.time, n])).start(0);
    return this.data;
  }
  async play() { const { Tone } = this; await Tone.start(); Tone.getTransport().start(); this.playing = true; }
  pause() { if (!this.Tone) return; this.Tone.getTransport().pause(); this.synth?.releaseAll(); this.playing = false; }
  stop() {
    if (!this.Tone) return;
    const T = this.Tone.getTransport(); T.stop(); T.cancel();
    this.part?.dispose(); this.part = null; this.synth?.releaseAll(); this.playing = false;
  }
  seek(sec) { if (this.Tone) { this.synth?.releaseAll(); this.Tone.getTransport().seconds = Math.max(0, sec); } }
  get time() { return this.Tone ? this.Tone.getTransport().seconds : 0; }
  get duration() { return this.data?.duration || 0; }
  setVolume(v) { if (this.vol) this.vol.volume.value = v <= 0.001 ? -Infinity : 20 * Math.log10(v) - 8; }
}

export function drawPianoRoll(canvas, data, progress = 0, colors = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!data || !data.notes.length) return;
  let lo = 127, hi = 0;
  data.notes.forEach((n) => { if (!n.drum) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); } });
  if (lo > hi) { lo = 30; hi = 90; }
  lo -= 2; hi += 2;
  const rows = hi - lo + 1, rh = Math.max(1.5, h / rows);
  const px = w / (data.duration || 1);
  const cut = progress * w;
  data.notes.forEach((n) => {
    const x = n.time * px, nw = Math.max(2, n.dur * px);
    const y = n.drum ? h - 3 : h - (n.midi - lo + 1) * rh;
    ctx.fillStyle = x < cut ? (colors.played || '#ff6fa8') : (colors.idle || 'rgba(27,35,64,.28)');
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, nw, Math.max(2, rh - 1), 2) : ctx.rect(x, y, nw, Math.max(2, rh - 1));
    ctx.fill();
  });
  ctx.fillStyle = colors.cursor || '#1b2340';
  ctx.fillRect(cut, 0, 1.5, h);
}
