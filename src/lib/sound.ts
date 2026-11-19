class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private ensureCtx(): AudioContext | null {
    if (!this.enabled || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType = "sine", gainVal = 0.08, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.65), now + duration);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  move() {
    this.tone(230, 0.055, "triangle", 0.11);
    this.tone(120, 0.045, "sine", 0.09, 0.01);
  }
  capture() {
    this.tone(340, 0.065, "triangle", 0.14);
    this.tone(160, 0.075, "sawtooth", 0.06, 0.015);
  }
  castle() {
    this.tone(240, 0.05, "triangle", 0.1, 0);
    this.tone(290, 0.055, "triangle", 0.1, 0.085);
  }
  check() {
    this.tone(540, 0.09, "sine", 0.1, 0);
    this.tone(420, 0.11, "sine", 0.09, 0.07);
  }
  lowTime() {
    this.tone(680, 0.06, "sine", 0.07, 0);
  }
  gameOver() {
    this.tone(392, 0.16, "triangle", 0.1, 0);
    this.tone(330, 0.18, "triangle", 0.09, 0.12);
    this.tone(262, 0.28, "triangle", 0.1, 0.25);
  }
  selectSeat() {
    this.tone(440, 0.045, "sine", 0.05);
  }
}

export const sound = new SoundEngine();
