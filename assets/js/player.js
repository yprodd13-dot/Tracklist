// Persistent bottom player: waveform for mp3/wav (wavesurfer), piano roll for MIDI.
import { icon, esc, fmtTime, coverStyle, toast } from './ui.js';
import { MidiPlayer, drawPianoRoll } from './midi.js';

const WS_URL = 'https://cdn.jsdelivr.net/npm/wavesurfer.js@7.8.11/dist/wavesurfer.esm.js';
export const isMidi = (t) => /midi|\/mid$/i.test(t?.mime || '') || /\.midi?$/i.test(t?.file_name || t?.title || '');

class Player extends EventTarget {
  constructor() {
    super();
    this.queue = []; this.index = -1; this.playing = false; this.loop = false; this.volume = 0.9;
    this.ws = null; this.midi = new MidiPlayer(); this.mode = 'audio'; this.counted = new Set();
  }

  mount() {
    if (this.el) return;
    const el = document.createElement('div');
    el.className = 'player glass';
    el.hidden = true;
    el.innerHTML = `
      <div class="pl-meta">
        <div class="pl-disc"><div class="pl-disc-label"></div></div>
        <div class="pl-text"><strong class="pl-title"></strong><span class="pl-sub"></span></div>
      </div>
      <div class="pl-main">
        <div class="pl-controls">
          <button class="icon-btn" data-act="prev" aria-label="Previous">${icon.prev}</button>
          <button class="pl-play" data-act="play" aria-label="Play">${icon.play}</button>
          <button class="icon-btn" data-act="next" aria-label="Next">${icon.next}</button>
          <button class="icon-btn pl-loop" data-act="loop" aria-label="Loop track" aria-pressed="false">${icon.loop}</button>
        </div>
        <div class="pl-track">
          <span class="pl-time pl-cur">0:00</span>
          <div class="pl-wave-wrap">
            <div class="pl-wave"></div>
            <canvas class="pl-roll" hidden></canvas>
            <div class="pl-markers"></div>
            <div class="pl-loading">Loading…</div>
          </div>
          <span class="pl-time pl-dur">0:00</span>
        </div>
      </div>
      <div class="pl-side">
        <label class="pl-vol" aria-label="Volume">${icon.volume}<input type="range" min="0" max="1" step="0.01" value="0.9"></label>
        <button class="icon-btn" data-act="comment" aria-label="Comment at this moment" hidden>${icon.chat}</button>
        <a class="icon-btn" data-act="download" aria-label="Download" hidden>${icon.download}</a>
        <button class="icon-btn" data-act="close" aria-label="Close player">${icon.close}</button>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const a = b.dataset.act;
      if (a === 'play') this.toggle();
      if (a === 'next') this.next();
      if (a === 'prev') this.prev();
      if (a === 'loop') { this.loop = !this.loop; b.setAttribute('aria-pressed', String(this.loop)); b.classList.toggle('on', this.loop); }
      if (a === 'close') this.close();
      if (a === 'comment') this.current?.onComment?.(this.time());
    });
    el.querySelector('.pl-vol input').addEventListener('input', (e) => this.setVolume(Number(e.target.value)));
    const roll = el.querySelector('.pl-roll');
    roll.addEventListener('click', (e) => {
      const r = roll.getBoundingClientRect();
      this.seek(((e.clientX - r.left) / r.width) * this.duration());
    });
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && this.current && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName)) { e.preventDefault(); this.toggle(); }
    });
  }

  async ensureWave() {
    if (this.ws) return this.ws;
    const { default: WaveSurfer } = await import(WS_URL);
    const css = getComputedStyle(document.documentElement);
    this.ws = WaveSurfer.create({
      container: this.el.querySelector('.pl-wave'),
      height: 40, barWidth: 2, barGap: 2, barRadius: 2, cursorWidth: 0, normalize: true,
      waveColor: css.getPropertyValue('--wave-idle').trim() || 'rgba(27,35,64,.25)',
      progressColor: css.getPropertyValue('--wave-played').trim() || '#ff6fa8',
    });
    this.ws.on('ready', () => { this.el.classList.remove('loading'); this.updateTime(); this.renderMarkers(); });
    this.ws.on('timeupdate', () => this.updateTime());
    this.ws.on('play', () => this.setState(true));
    this.ws.on('pause', () => this.setState(false));
    this.ws.on('finish', () => this.onFinish());
    this.ws.on('error', () => { this.el.classList.remove('loading'); toast('Could not load this track', 'error'); });
    return this.ws;
  }

  get current() { return this.queue[this.index]; }

  async play(queue, index = 0) {
    this.mount();
    this.queue = queue; this.index = index;
    await this.loadCurrent(true);
  }

  async loadCurrent(autoplay) {
    const t = this.current; if (!t) return;
    const el = this.el; el.hidden = false; document.body.classList.add('has-player');
    el.classList.add('loading');
    el.querySelector('.pl-title').textContent = t.title;
    el.querySelector('.pl-sub').textContent = t.subtitle || '';
    el.querySelector('.pl-disc-label').setAttribute('style', coverStyle(t.cover, t.seed || t.title));
    el.querySelector('[data-act=comment]').hidden = !t.onComment;
    const dl = el.querySelector('[data-act=download]');
    dl.hidden = !t.downloadUrl; if (t.downloadUrl) dl.href = t.downloadUrl;
    this.ws?.pause(); this.midi.stop(); cancelAnimationFrame(this.raf);
    this.dispatchEvent(new CustomEvent('change', { detail: t }));
    const roll = el.querySelector('.pl-roll'), wave = el.querySelector('.pl-wave');
    try {
      if (isMidi(t)) {
        this.mode = 'midi'; roll.hidden = false; wave.hidden = true;
        await this.midi.load(t.url);
        this.midi.setVolume(this.volume);
        el.classList.remove('loading');
        this.drawRoll(); this.renderMarkers(); this.updateTime();
        if (autoplay) await this.resume();
      } else {
        this.mode = 'audio'; roll.hidden = true; wave.hidden = false;
        const ws = await this.ensureWave();
        ws.setVolume(this.volume);
        await ws.load(t.url);
        if (autoplay) await ws.play();
      }
    } catch (e) {
      console.error(e); el.classList.remove('loading'); toast('Could not play this file', 'error');
    }
  }

  drawRoll() {
    const css = getComputedStyle(document.documentElement);
    drawPianoRoll(this.el.querySelector('.pl-roll'), this.midi.data, this.duration() ? this.time() / this.duration() : 0, {
      played: css.getPropertyValue('--wave-played').trim(), idle: css.getPropertyValue('--wave-idle').trim(), cursor: css.getPropertyValue('--ink').trim(),
    });
  }

  midiLoop() {
    cancelAnimationFrame(this.raf);
    const tick = () => {
      this.drawRoll(); this.updateTime();
      if (this.midi.time >= this.midi.duration - 0.02) { this.onFinish(); return; }
      if (this.midi.playing) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  async resume() {
    if (this.mode === 'midi') { await this.midi.play(); this.setState(true); this.midiLoop(); }
    else await this.ws?.play();
  }
  pause() {
    if (this.mode === 'midi') { this.midi.pause(); this.setState(false); cancelAnimationFrame(this.raf); this.drawRoll(); }
    else this.ws?.pause();
  }
  toggle() { this.playing ? this.pause() : this.resume(); }
  time() { return this.mode === 'midi' ? this.midi.time : (this.ws?.getCurrentTime() || 0); }
  duration() { return this.mode === 'midi' ? this.midi.duration : (this.ws?.getDuration() || 0); }
  seek(sec) {
    if (this.mode === 'midi') { this.midi.seek(sec); this.drawRoll(); this.updateTime(); }
    else if (this.ws && this.duration()) this.ws.seekTo(Math.min(1, Math.max(0, sec / this.duration())));
  }
  setVolume(v) { this.volume = v; this.ws?.setVolume(v); this.midi.setVolume(v); }
  next() { if (this.index < this.queue.length - 1) { this.index++; this.loadCurrent(true); } }
  prev() {
    if (this.time() > 3 || this.index === 0) { this.seek(0); return; }
    this.index--; this.loadCurrent(true);
  }
  onFinish() {
    this.setState(false);
    if (this.loop) { this.seek(0); this.resume(); return; }
    if (this.mode === 'midi') this.midi.stop();
    if (this.index < this.queue.length - 1) this.next();
    else { this.seek(0); }
  }
  close() {
    this.pause(); this.midi.stop(); this.el.hidden = true; document.body.classList.remove('has-player');
    this.queue = []; this.index = -1; this.dispatchEvent(new CustomEvent('change', { detail: null }));
  }

  setState(p) {
    this.playing = p;
    const btn = this.el.querySelector('.pl-play');
    btn.innerHTML = p ? icon.pause : icon.play;
    btn.setAttribute('aria-label', p ? 'Pause' : 'Play');
    this.el.classList.toggle('is-playing', p);
    document.body.classList.toggle('audio-playing', p);
    const t = this.current;
    if (p && t && !this.counted.has(t.id)) { this.counted.add(t.id); t.onFirstPlay?.(); }
    this.dispatchEvent(new CustomEvent('state', { detail: { playing: p, track: t } }));
  }

  updateTime() {
    this.el.querySelector('.pl-cur').textContent = fmtTime(this.time());
    this.el.querySelector('.pl-dur').textContent = fmtTime(this.duration());
    this.dispatchEvent(new CustomEvent('time', { detail: this.time() }));
  }

  setComments(trackId, comments) {
    const t = this.queue.find((q) => q.id === trackId); if (!t) return;
    t.comments = comments; if (t === this.current) this.renderMarkers();
  }

  renderMarkers() {
    const box = this.el.querySelector('.pl-markers'); box.innerHTML = '';
    const t = this.current, d = this.duration(); if (!t?.comments?.length || !d) return;
    t.comments.forEach((c) => {
      const m = document.createElement('button');
      m.className = 'pl-marker';
      m.style.left = `${Math.min(100, (c.at_seconds / d) * 100)}%`;
      m.title = `${c.author_name} at ${fmtTime(c.at_seconds)}: ${c.body}`;
      m.setAttribute('aria-label', m.title);
      m.innerHTML = `<span>${esc((c.author_name || '?')[0].toUpperCase())}</span>`;
      m.onclick = () => this.seek(Number(c.at_seconds));
      box.appendChild(m);
    });
  }
}

export const player = new Player();
