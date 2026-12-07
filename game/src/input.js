// 键盘与鼠标输入:方向键/WASD 移动,Shift 冲刺,空格射门,回车开球,R 重开。
// 只记录按键状态,不碰任何游戏逻辑,方便 main.js 与物理模块读取。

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

export function createInput() {
  const held = new Set();
  const pressed = new Set();
  const released = new Set();
  let onPointerDown = null;

  function keyDown(event) {
    const action = KEYMAP[event.code];
    if (!action) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
    if (!held.has(action)) pressed.add(action);
    held.add(action);
  }

  function keyUp(event) {
    const action = KEYMAP[event.code];
    if (!action) return;
    if (held.has(action)) released.add(action);
    held.delete(action);
  }

  function pointerDown(event) {
    event.preventDefault();
    if (onPointerDown) onPointerDown();
  }

  return {
    attach(target) {
      target.addEventListener('keydown', keyDown);
      target.addEventListener('keyup', keyUp);
      target.addEventListener('pointerdown', pointerDown);
    },
    detach(target) {
      target.removeEventListener('keydown', keyDown);
      target.removeEventListener('keyup', keyUp);
      target.removeEventListener('pointerdown', pointerDown);
    },
    setPointerHandler(handler) {
      onPointerDown = handler;
    },
    held(action) {
      return held.has(action);
    },
    // 读一次即清零:射门、确认、重开这类"按一下"的动作只触发一帧。
    pressed(action) {
      const hit = pressed.has(action);
      if (hit) pressed.delete(action);
      return hit;
    },
    // 松开的那一帧:蓄力射门靠它出脚。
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
