// 键盘与指针输入。只记录按键状态,不碰游戏逻辑,
// 供 main.js 与物理模块每帧读取。
// 空格有两种读法:pressed 是"按下的那一帧"(点射),
// released 是"松开的那一帧"(蓄力射门靠它出脚)。
// 第 5 轮是本会话全量重写,行为与第 4 轮一致。

const KEYMAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  Space: 'shoot',
  Enter: 'confirm',
  KeyR: 'restart',
};

const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

export function createInput() {
  const held = new Set();
  const pressed = new Set();
  const released = new Set();
  let pointerHandler = null;

  function onKeyDown(event) {
    const action = KEYMAP[event.code];
    if (!action) return;
    if (SCROLL_KEYS.includes(event.code)) event.preventDefault();
    if (!held.has(action)) pressed.add(action);
    held.add(action);
  }

  function onKeyUp(event) {
    const action = KEYMAP[event.code];
    if (!action) return;
    if (held.has(action)) released.add(action);
    held.delete(action);
  }

  function onPointerDown(event) {
    event.preventDefault();
    if (pointerHandler) pointerHandler();
  }

  return {
    attach(target) {
      target.addEventListener('keydown', onKeyDown);
      target.addEventListener('keyup', onKeyUp);
      target.addEventListener('pointerdown', onPointerDown);
    },
    detach(target) {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('pointerdown', onPointerDown);
    },
    setPointerHandler(handler) {
      pointerHandler = handler;
    },
    held(action) {
      return held.has(action);
    },
    // 读一次即清零:按一下的动作只触发一帧。
    pressed(action) {
      const hit = pressed.has(action);
      if (hit) pressed.delete(action);
      return hit;
    },
    // 松开的那一帧,同样读一次即清零。
    released(action) {
      const hit = released.has(action);
      if (hit) released.delete(action);
      return hit;
    },
    peekPressed(action) {
      return pressed.has(action);
    },
    clearPressed() {
      pressed.clear();
      released.clear();
    },
    // 每帧供物理步进读取的方向向量(已归一化)。
    moveVector() {
      const x = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
      const y = (this.held('down') ? 1 : 0) - (this.held('up') ? 1 : 0);
      const length = Math.hypot(x, y);
      if (length === 0) return { x: 0, y: 0 };
      return { x: x / length, y: y / length };
    },
  };
}
