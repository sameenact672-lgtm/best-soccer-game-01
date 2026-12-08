// audio.js — WebAudio 现场合成音效，离线能响，不加载任何音频文件。
// 分层：踢球声、扑救声独立、进球声两段上扬、哨声、挡下、抢断、点击各不同。
export function createAudio() {
  let ac = null;
  let master = null;

  function ensure() {
    if (ac) return ac;
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      ac = new Ctor();
      master = ac.createGain();
      master.gain.value = 0.5;
      master.connect(ac.destination);
    } catch {
      ac = null;
    }
    return ac;
  }

  function tone(freqFrom, freqTo, seconds, type, gainValue, when = 0) {
    const ctx = ensure();
    if (!ctx || !master) return;
    try {
      const t0 = ctx.currentTime + when;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqFrom, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t0 + seconds);
      gain.gain.setValueAtTime(gainValue, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t0);
      osc.stop(t0 + seconds + 0.02);
    } catch {
      // 音频失败不影响游戏。
    }
  }

  function noise(seconds, gainValue, freq, when = 0) {
    const ctx = ensure();
    if (!ctx || !master) return;
    try {
      const t0 = ctx.currentTime + when;
      const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = gainValue;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(t0);
    } catch {
      // 音频失败不影响游戏。
    }
  }

  return {
    unlock() {
      const ctx = ensure();
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    // 踢球：低沉一记，蓄力越满越响。
    kick(charge = 0.5) {
      tone(160, 55, 0.09, 'sine', 0.25 + charge * 0.35);
      noise(0.05, 0.12, 900);
    },
    // 扑救：独立音色，高音 blip + 气流声，和踢球一听就不同。
    save() {
      tone(880, 660, 0.07, 'triangle', 0.22);
      noise(0.09, 0.16, 2400);
    },
    // 进球：两段上扬（523 → 784），加一点欢呼气流。
    goal() {
      tone(523, 523, 0.16, 'triangle', 0.3);
      tone(784, 784, 0.24, 'triangle', 0.3, 0.16);
      noise(0.4, 0.1, 1200, 0.05);
    },
    // 哨声：两短一长。
    whistle() {
      tone(2100, 2100, 0.12, 'square', 0.08);
      tone(2100, 2100, 0.12, 'square', 0.08, 0.18);
      tone(2100, 1900, 0.3, 'square', 0.08, 0.36);
    },
    // 射门被挡：闷响。
    block() {
      tone(95, 60, 0.08, 'sine', 0.28);
    },
    // 抢断：短促摩擦声。
    tackle() {
      noise(0.08, 0.18, 500);
    },
    // 点击：轻 blip。
    click() {
      tone(660, 660, 0.04, 'sine', 0.12);
    },
  };
}
