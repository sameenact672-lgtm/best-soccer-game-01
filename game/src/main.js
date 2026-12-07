// 主循环:状态机、输入接线、音效接线、截图用的 ?shot= 初始状态。
// 正常打开是标题屏;?shot=start|play|goal|save|end 只为截图摆拍,
// 画的仍是游戏自己的代码与状态,不是拼出来的图。
// 第 5 轮是本会话全量重写,流程与第 4 轮一致:扑救事件走独立的 save() 音效,
// 蓄力瞄准箭由 render.js 在 charge > 0.02 时画出,这里只负责把输入原样传给物理层。
import { GOAL_FREEZE_SECONDS, VIEW } from './config.js';
import { createInput } from './input.js';
import { createSoundFX } from './audio.js';
import { STATES, createMatch, formatClock, startMatch, stepMatch } from './physics.js';
import { createRenderer } from './render.js';

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
canvas.width = VIEW.width;
canvas.height = VIEW.height;

const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') || 1);
const match = createMatch(seed);
const input = createInput();
const sound = createSoundFX();
const renderer = createRenderer(canvas);
input.attach(window);

function announce(text) {
  if (statusLine) statusLine.textContent = text;
}

function applyShotPreset() {
  const shot = params.get('shot');
  if (!shot) return;
  if (shot === 'start') {
    match.state = STATES.TITLE;
  } else if (shot === 'play') {
    startMatch(match);
    match.state = STATES.PLAY;
    match.clock = 47;
    match.score = { you: 1, cpu: 0 };
    // 组织进攻帧:带球直面防守队员,球门在前方,跑位和路线一眼看懂。
    match.player.x = 430;
    match.player.y = 318;
    match.ai.x = 605;
    match.ai.y = 296;
    match.ball.x = 466;
    match.ball.y = 320;
    match.ball.vx = 150;
    match.ball.vy = 6;
    match.ball.trail = [
      { x: 418, y: 316 },
      { x: 434, y: 318 },
      { x: 450, y: 319 },
    ];
  } else if (shot === 'goal') {
    startMatch(match);
    match.state = STATES.GOAL;
    match.freezeTimer = GOAL_FREEZE_SECONDS;
    match.clock = 63;
    match.score = { you: 1, cpu: 0 };
    match.goalMessage = 'GOAL! 你进啦!';
    match.lastScorer = 'you';
    match.player.x = 820;
    match.player.y = 300;
    match.ai.x = 640;
    match.ai.y = 380;
    match.ball.x = 900;
    match.ball.y = 342;
  } else if (shot === 'save') {
    startMatch(match);
    match.state = STATES.PLAY;
    match.clock = 58;
    match.score = { you: 1, cpu: 0 };
    match.player.x = 215;
    match.player.y = 285;
    match.ai.x = 520;
    match.ai.y = 420;
    match.keeperYou.x = 58;
    match.keeperYou.y = 302;
    match.ball.x = 98;
    match.ball.y = 308;
    match.ball.vx = -520;
    match.ball.vy = -26;
  } else if (shot === 'end') {
    startMatch(match);
    match.state = STATES.FULL_TIME;
    match.clock = 0;
    match.score = { you: 2, cpu: 1 };
    match.stats = { shotsYou: 7, shotsCpu: 5, savesYou: 3, savesCpu: 4 };
    match.records = { streak: 2, best: 3 };
  }
}

let hitstopUntil = 0;
let slowmoUntil = 0;

function updateRecords() {
  try {
    const raw = localStorage.getItem('soccer-records');
    const rec = raw ? JSON.parse(raw) : { streak: 0, best: 0 };
    const diff = match.score.you - match.score.cpu;
    rec.streak = diff > 0 ? rec.streak + 1 : 0;
    rec.best = Math.max(rec.best, diff);
    localStorage.setItem('soccer-records', JSON.stringify(rec));
    match.records = rec;
  } catch {
    // 存不了就只显示本局,不挡游戏。
  }
}

function handleEvents(events) {
  for (const event of events) {
    if (event.type === 'kick' || event.type === 'block' || event.type === 'tackle') sound.kick();
    if (event.type === 'save') sound.save();
    if (event.type === 'kick') hitstopUntil = performance.now() + 65;
    if (event.type === 'whistle') sound.whistle();
    if (event.type === 'goal') {
      sound.cheer();
      slowmoUntil = performance.now() + 350;
      announce(`${match.goalMessage} 比分 ${match.score.you} 比 ${match.score.cpu}`);
    }
    if (event.type === 'fulltime') {
      sound.fullTime();
      updateRecords();
      announce(`终场,比分 ${match.score.you} 比 ${match.score.cpu}`);
    }
  }
}

function confirmPressed() {
  return input.pressed('confirm') || input.pressed('shoot');
}

let pointerPressed = false;
input.setPointerHandler(() => {
  pointerPressed = true;
});

let lastTime = performance.now();
let lastAnnouncedClock = '';

function frame(now) {
  const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (match.state === STATES.TITLE) {
    if (confirmPressed() || pointerPressed) {
      sound.ensure();
      startMatch(match);
      announce('开球!方向键带球,空格射门');
    }
  } else if (match.state === STATES.FULL_TIME) {
    if (input.pressed('restart') || confirmPressed() || pointerPressed) {
      sound.ensure();
      startMatch(match);
      announce('开球!方向键带球,空格射门');
    }
  } else if (params.get('shot')) {
    // 截图摆拍:只渲染预置的那一帧,不步进,构图不许漂。
  } else if (performance.now() < hitstopUntil) {
    // 顿帧:出脚后短暂冻住画面,让这一脚"沉"一下,只渲染不步进。
  } else {
    const scaledDt = performance.now() < slowmoUntil ? dt * 0.35 : dt;
    const events = stepMatch(
      match,
      {
        move: input.moveVector(),
        sprint: input.held('sprint'),
        shoot: input.pressed('shoot'),
        shootHeld: input.held('shoot'),
        shootReleased: input.released('shoot'),
      },
      scaledDt,
    );
    handleEvents(events);
    const clockText = formatClock(match.clock);
    if (clockText !== lastAnnouncedClock) {
      lastAnnouncedClock = clockText;
      announce(`比分 ${match.score.you} 比 ${match.score.cpu},剩余 ${clockText}`);
    }
  }
  pointerPressed = false;
  input.clearPressed();
  renderer.render(match, now / 1000);
  requestAnimationFrame(frame);
}

applyShotPreset();
announce('小小足球 1v1:方向键带球,空格射门,90 秒定胜负');
requestAnimationFrame(frame);
