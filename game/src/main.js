// main.js — 主循环与状态机：接线输入、物理、渲染、音效、播报。
// ?seed=N 复现对局；?shot=start|play|goal|save|end 定格预置帧供截图，
// 预置帧只渲染不推进，画面不随时间漂移。
import { VIEW } from './config.js';
import { createMatch, startMatch, stepMatch, STATES } from './physics.js';
import { drawGame } from './render.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';

const DT = 1 / 60;
const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed') || 0);
const shotParam = params.get('shot') || '';
const baseSeed = seedParam > 0 ? seedParam : (Date.now() % 100000) + 1;

const canvas = document.getElementById('game');
canvas.width = VIEW.width;
canvas.height = VIEW.height;
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const audio = createAudio();
const input = createInput();
input.attach(window);

let match = createMatch(baseSeed);
let prevState = match.state;
let shotMode = false;

const STREAK_KEY = 'soccer-streak-v1';

function loadStreak() {
  try {
    const raw = localStorage.getItem(STREAK_KEY);
    if (!raw) return { streak: 0, bestDiff: 0 };
    const v = JSON.parse(raw);
    return { streak: v.streak | 0, bestDiff: v.bestDiff | 0 };
  } catch {
    return { streak: 0, bestDiff: 0 };
  }
}

function onFullTime() {
  const v = loadStreak();
  const diff = match.score.you - match.score.cpu;
  if (diff > 0) v.streak += 1;
  else v.streak = 0;
  if (diff > v.bestDiff) v.bestDiff = diff;
  try {
    localStorage.setItem(STREAK_KEY, JSON.stringify(v));
  } catch {
    // 隐私模式下存不了也照常显示本局数据。
  }
  match.endStats = { streak: v.streak, bestDiff: v.bestDiff };
}

function restart() {
  match = createMatch((Date.now() % 100000) + 1);
  prevState = match.state;
  audio.click();
}

// ?shot= 预置帧：直接摆好一个定格局面，只渲染不推进。
function buildShotMatch(shot, seed) {
  const m = createMatch(seed);
  const cy = 342;
  if (shot === 'start') return m; // 第一屏：开球阵型 + 操作面板
  if (shot === 'play') {
    startMatch(m);
    m.state = STATES.PLAYING;
    m.elapsed = 34;
    m.timeLeft = 56;
    m.stats = { youShots: 2, cpuShots: 1, youSaves: 0, cpuSaves: 1 };
    m.player.x = 690;
    m.player.y = 290;
    m.player.facingX = 1;
    m.player.facingY = 0.1;
    m.cpu.x = 760;
    m.cpu.y = 330;
    m.cpu.facingX = -1;
    m.cpu.facingY = 0;
    m.keeperCpu.x = 900;
    m.keeperCpu.y = 330;
    m.keeperYou.x = 60;
    m.keeperYou.y = 350;
    m.ball.owner = 'you';
    m.ball.x = 712;
    m.ball.y = 292;
    m.charging = true;
    m.chargeTime = 0.3;
    m.aimLock = { x: 1, y: 0.1 };
    return m;
  }
  if (shot === 'goal') {
    m.state = STATES.GOAL;
    m.goalTimer = 1.4;
    m.goalScorer = 'you';
    m.score = { you: 1, cpu: 0 };
    m.elapsed = 41;
    m.timeLeft = 49;
    m.stats = { youShots: 3, cpuShots: 1, youSaves: 0, cpuSaves: 1 };
    m.ball.owner = null;
    m.ball.x = 928;
    m.ball.y = 352;
    m.ball.vx = 0;
    m.ball.vy = 0;
    m.player.x = 700;
    m.player.y = 300;
    m.cpu.x = 700;
    m.cpu.y = 380;
    m.keeperCpu.x = 890;
    m.keeperCpu.y = 360;
    m.keeperCpuDive = 0.2;
    m.shake = 6;
    return m;
  }
  if (shot === 'save') {
    m.state = STATES.PLAYING;
    m.elapsed = 52;
    m.timeLeft = 38;
    m.stats = { youShots: 4, cpuShots: 2, youSaves: 1, cpuSaves: 1 };
    m.keeperCpu.x = 880;
    m.keeperCpu.y = 330;
    m.keeperCpuDive = 0.2;
    m.ball.owner = null;
    m.ball.x = 850;
    m.ball.y = 318;
    m.ball.vx = -260;
    m.ball.vy = 30;
    m.player.x = 720;
    m.player.y = 290;
    m.cpu.x = 760;
    m.cpu.y = 360;
    return m;
  }
  if (shot === 'end') {
    m.state = STATES.FULL_TIME;
    m.elapsed = 90;
    m.timeLeft = 0;
    m.score = { you: 3, cpu: 2 };
    m.stats = { youShots: 9, cpuShots: 7, youSaves: 3, cpuSaves: 2 };
    m.endStats = { streak: 2, bestDiff: 3 };
    m.player.x = 480;
    m.player.y = 300;
    m.cpu.x = 520;
    m.cpu.y = 380;
    return m;
  }
  return m;
}

if (['start', 'play', 'goal', 'save', 'end'].includes(shotParam)) {
  match = buildShotMatch(shotParam, baseSeed);
  prevState = match.state;
  shotMode = true;
}

function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function updateStatus() {
  if (!statusEl) return;
  const stateWord =
    match.state === STATES.MENU
      ? '点击开始'
      : match.state === STATES.KICKOFF
        ? '开球'
        : match.state === STATES.GOAL
          ? 'GOAL'
          : match.state === STATES.FULL_TIME
            ? '终场'
            : '比赛中';
  statusEl.textContent =
    `比分 ${match.score.you} 比 ${match.score.cpu}，剩余 ${formatClock(match.timeLeft)}，${stateWord}`;
}

function drainEvents() {
  for (const e of match.events) {
    if (e.type === 'kick') audio.kick(e.charge ?? 0.5);
    else if (e.type === 'save') audio.save();
    else if (e.type === 'goal') audio.goal();
    else if (e.type === 'whistle') audio.whistle();
    else if (e.type === 'block') audio.block();
    else if (e.type === 'tackle') audio.tackle();
  }
}

input.setPointerHandler(() => {
  audio.unlock();
  if (shotMode) return;
  if (match.state === STATES.MENU) {
    audio.click();
    startMatch(match);
  } else if (match.state === STATES.FULL_TIME) {
    restart();
  }
});

window.addEventListener('keydown', () => audio.unlock(), { once: true });

let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (shotMode) {
    drawGame(ctx, match);
    updateStatus();
    return;
  }
  if (input.pressed('restart')) restart();
  if (match.state === STATES.MENU && (input.pressed('shoot') || input.pressed('confirm'))) {
    audio.click();
    startMatch(match);
  }
  acc += elapsed;
  let steps = 0;
  while (acc >= DT && steps < 5) {
    stepMatch(
      match,
      { move: input.moveVector(), sprint: input.held('sprint'), shoot: input.held('shoot') },
      DT,
      Math.random,
    );
    drainEvents();
    acc -= DT;
    steps += 1;
    if (match.state === STATES.FULL_TIME && prevState !== STATES.FULL_TIME) onFullTime();
    prevState = match.state;
  }
  if (steps === 5) acc = 0;
  drawGame(ctx, match);
  updateStatus();
}

updateStatus();
requestAnimationFrame(frame);
