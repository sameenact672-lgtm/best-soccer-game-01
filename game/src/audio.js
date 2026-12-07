// 合成音效:全部用 WebAudio 现场生成,不加载任何音频文件,离线也能响。
// 首次手势(按键或点击)后才建 AudioContext,遵守自动播放策略。
// 第 5 轮是本会话全量重写,音色与第 4 轮一致:踢球、扑救、进球、哨声四档各有辨识度——
// 踢球是低沉闷响,扑救是中频短脆的"啪",进球是人群欢呼加两段上扬,
// 哨声是高频方波。save() 是第 4 轮新加的,以前扑救和踢球共用一个音。

export function createSoundFX() {
  let context = null;
  let master = null;

  function ensure() {
    if (context) {
      if (context.state === 'suspended') void context.resume();
      return true;
    }
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return false;
      context = new AudioContextClass();
      master = context.createGain();
      master.gain.value = 0.5;
      master.connect(context.destination);
      return true;
    } catch {
      return false;
    }
  }

  function tone({ frequency, endFrequency, duration, type, volume, when = 0 }) {
    if (!context) return;
    const start = context.currentTime + when;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), start + duration);
    }
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  function noise({ duration, volume, filterFrequency, when = 0 }) {
    if (!context) return;
    const start = context.currentTime + when;
    const length = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFrequency;
    filter.Q.value = 0.8;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(start);
  }

  return {
    ensure,
    // 踢球:低沉短促的闷响,正弦下滑 150→60Hz。
    kick() {
      tone({ frequency: 150, endFrequency: 60, duration: 0.09, type: 'sine', volume: 0.6 });
      noise({ duration: 0.05, volume: 0.25, filterFrequency: 800 });
    },
    // 扑救:中频短脆的一声"啪",三角波 220→90Hz,比踢球亮、比进球短。
    save() {
      tone({ frequency: 240, endFrequency: 95, duration: 0.07, type: 'triangle', volume: 0.55 });
      noise({ duration: 0.04, volume: 0.3, filterFrequency: 1800 });
    },
    // 开球哨:两声短哨。
    whistle(long = false) {
      tone({ frequency: 2350, duration: 0.16, type: 'square', volume: 0.16 });
      tone({ frequency: 2350, duration: 0.16, type: 'square', volume: 0.16, when: 0.2 });
      if (long) tone({ frequency: 2350, duration: 0.5, type: 'square', volume: 0.16, when: 0.42 });
    },
    // 进球:人群欢呼的噪声打底,两段上扬的三角波收尾(660→990 再 880→1320)。
    cheer() {
      noise({ duration: 1.4, volume: 0.5, filterFrequency: 1100 });
      noise({ duration: 1.0, volume: 0.35, filterFrequency: 2400, when: 0.1 });
      tone({ frequency: 660, endFrequency: 990, duration: 0.35, type: 'triangle', volume: 0.2, when: 0.05 });
      tone({ frequency: 880, endFrequency: 1320, duration: 0.4, type: 'triangle', volume: 0.18, when: 0.38 });
    },
    // 终场:低沉的三声哨,最后一声拉长。
    fullTime() {
      tone({ frequency: 2100, duration: 0.14, type: 'square', volume: 0.16 });
      tone({ frequency: 2100, duration: 0.14, type: 'square', volume: 0.16, when: 0.18 });
      tone({ frequency: 2100, duration: 0.55, type: 'square', volume: 0.18, when: 0.38 });
    },
  };
}
