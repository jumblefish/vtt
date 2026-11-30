/* Browser-synthesised timer chime with autoplay-safe unlocking. */

export class AudioEngine {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.master = null;
    this.pending = false;
    this.unlocked = false;
    this._unlock = this._unlock.bind(this);
    document.addEventListener("pointerdown", this._unlock, { passive: true });
    document.addEventListener("keydown", this._unlock);
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      this.ctx = new AudioCtor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._gain();
      this.master.connect(this.ctx.destination);
    } catch (error) {
      console.warn("[OSR VTT] audio unavailable", error);
      this.ctx = null;
    }
    return this.ctx;
  }

  _gain() {
    return Math.max(0, Math.min(1, Number(this.settings.volume) || 0)) * 0.36;
  }

  _unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().then(() => {
        this.unlocked = ctx.state === "running";
        if (this.unlocked && this.pending) {
          this.pending = false;
          this.chime();
        }
      }).catch(() => { /* browser still blocking */ });
    } else {
      this.unlocked = ctx.state === "running";
      if (this.unlocked && this.pending) {
        this.pending = false;
        this.chime();
      }
    }
    if (this.unlocked) {
      document.removeEventListener("pointerdown", this._unlock);
      document.removeEventListener("keydown", this._unlock);
    }
  }

  setEnabled(enabled) {
    this.settings.enabled = Boolean(enabled);
    if (this.settings.enabled) this._unlock();
  }

  setVolume(volume) {
    this.settings.volume = Math.max(0, Math.min(1, Number(volume) || 0));
    if (this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this._gain(), now, 0.03);
    }
  }

  /** Returns "played", "pending", or "muted". */
  playExpiry() {
    if (!this.settings.enabled || this.settings.volume <= 0) return "muted";
    const ctx = this._ensureContext();
    if (!ctx) return "muted";
    if (ctx.state === "running") {
      this.chime();
      return "played";
    }
    if (ctx.state === "suspended") {
      ctx.resume().then(() => {
        if (ctx.state === "running") this.chime();
        else this.pending = true;
      }).catch(() => { this.pending = true; });
      return this.unlocked ? "played" : "pending";
    }
    this.pending = true;
    return "pending";
  }

  chime() {
    const ctx = this.ctx;
    if (!ctx) {
      this.pending = true;
      return;
    }
    if (ctx.state !== "running") {
      this.pending = true;
      ctx.resume?.().catch(() => {});
      return;
    }
    try {
      const start = ctx.currentTime + 0.02;
      const master = this.master;
      const gain = this._gain();
      master.gain.cancelScheduledValues(start);
      master.gain.setValueAtTime(gain, start);

      // Three soft bell strikes: a bright fundamental with quiet harmonics.
      const strikes = [
        { at: 0.0, freq: 1046.5, lift: 0.9 },
        { at: 0.19, freq: 1318.5, lift: 0.72 },
        { at: 0.38, freq: 1568.0, lift: 0.55 },
      ];
      for (const strike of strikes) {
        const when = start + strike.at;
        for (const [ratio, level] of [[1, 1], [2.01, 0.22], [3.02, 0.08]]) {
          const osc = ctx.createOscillator();
          const env = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(strike.freq * ratio, when);
          const peak = 0.32 * strike.lift * level;
          env.gain.setValueAtTime(0.0001, when);
          env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + 0.012);
          env.gain.exponentialRampToValueAtTime(0.0001, when + 1.25);
          osc.connect(env);
          env.connect(master);
          osc.start(when);
          osc.stop(when + 1.35);
        }
      }
    } catch (error) {
      console.warn("[OSR VTT] chime failed", error);
    }
  }
}
