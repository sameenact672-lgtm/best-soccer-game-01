// physics.js — 1v1 足球纯逻辑：移动、带球、射门、抢断、门将、进球、计时、开球。
// 无 DOM，可在 Node/bun 里跑；每步的随机数由调用方传入 random()，便于复现。
// 玩家攻右门（x 大的一端），AI 攻左门。红线数值只读 config.js，不在这里改。
import {
  PITCH,
  MATCH_SECONDS,
  GOAL_FREEZE_SECONDS,
  KICKOFF_FREEZE_SECONDS,
  PLAYER,
  AI,
  KEEPER,
  BALL,
  SHOOT,
  mulberry32,
} from './config.js';
import { updateAI } from './ai.js';

export const STATES = {
  MENU: 'menu',
  KICKOFF: 'kickoff',
  PLAYING: 'playing',
  GOAL: 'goal',
  FULL_TIME: 'fulltime',
};

// 本文件自己的手感常数（非红线）：加速度、蓄力、硬直、护球窗口。
const CHARGE_FULL_SECONDS = 0.5; // 蓄满出脚的时间；450ms 左右是重炮门槛
const STUN_SECONDS = 0.4; // 被断后的短暂硬直
const SHIELD_SECONDS = 0.6; // 护球变向的保护窗口
const KICKOFF_PROTECT_SECONDS = 1.2; // 玩家开球后 AI 不抢断不贴球
const PLAYER_ACCEL = 2400;
const PLAYER_DECEL = 2000;
const AI_ACCEL = 2200;
const BALL_DAMPING = 0.55; // 滚球每秒的自然减速（指数）
const EDGE_BRAKE = 2.2; // 靠上下边线时的额外刹车
const EDGE_BAND = 56; // 边线带宽度
const GOAL_LINE_CLEAR = 90; // 距门线 90px 以内，边线刹车不把球钉死（第 8 轮改动一）

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (x, y) => {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
};

const goalCenterY = () => PITCH.y + PITCH.height / 2;
const mouthTop = () => goalCenterY() - PITCH.goalMouth / 2;
const mouthBottom = () => goalCenterY() + PITCH.goalMouth / 2;
const leftLine = () => PITCH.x;
const rightLine = () => PITCH.x + PITCH.width;

function makeEntity(x, y, radius) {
  return { x, y, vx: 0, vy: 0, radius, facingX: 1, facingY: 0 };
}

export function createMatch(seed = 1) {
  const match = {
    seed,
    random: mulberry32(seed),
    state: STATES.MENU,
    elapsed: 0,
    timeLeft: MATCH_SECONDS,
    score: { you: 0, cpu: 0 },
    stats: { youShots: 0, cpuShots: 0, youSaves: 0, cpuSaves: 0 },
    player: makeEntity(380, goalCenterY(), PLAYER.radius),
    cpu: makeEntity(580, goalCenterY(), AI.radius),
    keeperYou: makeEntity(leftLine() + KEEPER.homeOffset, goalCenterY(), KEEPER.radius),
    keeperCpu: makeEntity(rightLine() - KEEPER.homeOffset, goalCenterY(), KEEPER.radius),
    ball: { x: 402, y: goalCenterY(), vx: 0, vy: 0, radius: BALL.radius, owner: 'you', lastShooter: null, ignoreTimer: 0 },
    kickoffTeam: 'you',
    freezeTimer: 0,
    goalTimer: 0,
    goalScorer: null,
    hitStop: 0,
    shake: 0,
    protectTimer: 0,
    shootCooldownYou: 0,
    shootCooldownCpu: 0,
    tackleCooldown: 0,
    challengeCooldown: 0,
    shotFiredThisFrame: false,
    charging: false,
    chargeTime: 0,
    aimLock: null,
    playerStun: 0,
    aiStun: 0,
    shieldTimer: 0,
    sprintLocked: false,
    prevMoveX: 0,
    prevMoveY: 0,
    aiIntent: { move: { x: 0, y: 0 }, sprint: false, shoot: false, clear: false, tackle: false, aimX: 0, aimY: 0 },
    aiThinkTimer: 0,
    keeperYouTargetY: goalCenterY(),
    keeperCpuTargetY: goalCenterY(),
    keeperYouReact: 0,
    keeperCpuReact: 0,
    keeperYouError: 0,
    keeperCpuError: 0,
    keeperErrorOwner: null,
    keeperYouDive: 0,
    keeperCpuDive: 0,
    keeperYouDiveX: 0,
    keeperYouDiveY: 0,
    keeperCpuDiveX: 0,
    keeperCpuDiveY: 0,
    keeperYouSaveCd: 0,
    keeperCpuSaveCd: 0,
    events: [],
  };
  placeKickoff(match, 'you');
  match.state = STATES.MENU;
  return match;
}

// 开球站位：开球方脚下拿球，双方门将站门前。只摆位置，不改比分和时间。
export function placeKickoff(match, team) {
  const cy = goalCenterY();
  match.player.x = 380;
  match.player.y = cy;
  match.player.vx = 0;
  match.player.vy = 0;
  match.player.facingX = 1;
  match.player.facingY = 0;
  match.player.stamina = PLAYER.staminaMax;
  match.cpu.x = 580;
  match.cpu.y = cy;
  match.cpu.vx = 0;
  match.cpu.vy = 0;
  match.cpu.facingX = -1;
  match.cpu.facingY = 0;
  match.keeperYou.x = leftLine() + KEEPER.homeOffset;
  match.keeperYou.y = cy;
  match.keeperYou.vx = 0;
  match.keeperYou.vy = 0;
  match.keeperCpu.x = rightLine() - KEEPER.homeOffset;
  match.keeperCpu.y = cy;
  match.keeperCpu.vx = 0;
  match.keeperCpu.vy = 0;
  match.ball.vx = 0;
  match.ball.vy = 0;
  match.ball.lastShooter = null;
  match.ball.ignoreTimer = 0;
  if (team === 'you') {
    match.ball.x = 402;
    match.ball.y = cy;
    match.ball.owner = 'you';
  } else {
    match.ball.x = 558;
    match.ball.y = cy;
    match.ball.owner = 'cpu';
  }
  match.kickoffTeam = team;
  match.freezeTimer = KICKOFF_FREEZE_SECONDS;
  match.charging = false;
  match.chargeTime = 0;
  match.aimLock = null;
  match.playerStun = 0;
  match.aiStun = 0;
  match.shieldTimer = 0;
  match.keeperYouDive = 0;
  match.keeperCpuDive = 0;
  match.state = STATES.KICKOFF;
}

export function startMatch(match) {
  placeKickoff(match, match.kickoffTeam || 'you');
}

function finishMatch(match) {
  match.state = STATES.FULL_TIME;
  match.timeLeft = 0;
  match.events.push({ type: 'whistle' });
}

function onGoal(match, scorer) {
  if (scorer === 'you') match.score.you += 1;
  else match.score.cpu += 1;
  match.state = STATES.GOAL;
  match.goalTimer = GOAL_FREEZE_SECONDS;
  match.goalScorer = scorer;
  match.ball.vx = 0;
  match.ball.vy = 0;
  match.charging = false;
  match.shake = 14;
  match.events.push({ type: 'goal', side: scorer });
}

// 远角方向：球在中线上方就打下角，反之打上角，瞄点收进门柱内侧 6px。
function farPostDir(ball, goalX) {
  const cy = goalCenterY();
  const ty = ball.y < cy ? mouthBottom() - 6 : mouthTop() + 6;
  return norm(goalX - ball.x, ty - ball.y);
}

// 距离衰减：两段——320px 内基本满力，越远越弱、散布越大，下限 0.38。
function shootFalloff(distance) {
  if (distance <= SHOOT.spreadGrowthDistance) return clamp(SHOOT.falloffBase - distance / 1400, SHOOT.falloffFloor, 1);
  return clamp(SHOOT.falloffBase - distance / 650, SHOOT.falloffFloor, 1);
}

function shootSpread(distance, charge) {
  const extra = Math.max(0, distance - SHOOT.spreadGrowthDistance) / 1000;
  return SHOOT.spreadRadians + extra * 0.12 - charge * 0.015;
}

// 出脚：算方向、力量、散布、封堵，球变自由球。charge 0..1（AI 射门按 1 算）。
// 返回 true 表示这脚踢出去了；同帧已有另一脚时返回 false（同帧射门互斥）。
function fireShot(match, side, charge, aimDir, random) {
  if (match.shotFiredThisFrame) return false;
  const ball = match.ball;
  const isYou = side === 'you';
  const goalX = isYou ? rightLine() : leftLine();
  const distance = Math.hypot(goalX - ball.x, goalCenterY() - ball.y);
  const base = farPostDir(ball, goalX);
  let dir;
  if (aimDir && (aimDir.x !== 0 || aimDir.y !== 0)) {
    const a = norm(aimDir.x, aimDir.y);
    dir = norm(a.x * 0.65 + base.x * 0.35, a.y * 0.65 + base.y * 0.35);
  } else {
    dir = base;
  }
  // 散布：玩家按距离，AI 另有误差模型（见下）。
  let angle = Math.atan2(dir.y, dir.x);
  let power;
  if (isYou) {
    const spread = shootSpread(distance, charge);
    angle += (random() * 2 - 1) * spread;
    power = SHOOT.power * shootFalloff(distance) * (0.7 + 0.6 * charge);
  } else {
    if (random() < AI.errorChance) angle += (random() * 2 - 1) * AI.maxErrorRadians;
    else angle += (random() * 2 - 1) * SHOOT.spreadRadians;
    power = AI.shootPower * shootFalloff(distance);
  }
  dir = { x: Math.cos(angle), y: Math.sin(angle) };

  // 线路封堵：出脚瞬间，防守方站在射门线路走廊内（距射门线 34px 以内、
  // 在射手与球门之间）就把球挡下；蓄力 >= 0.75 的重炮穿过线路封堵，
  // 只有贴身 25px 以内的身体能挡下。
  // 封堵只看出场防守队员；门将不参与线路封堵，靠扑救和身体挡球。
  const defenders = isYou ? [match.cpu] : [match.player];
  let blocked = false;
  for (const d of defenders) {
    const dx = d.x - ball.x;
    const dy = d.y - ball.y;
    const along = dx * dir.x + dy * dir.y;
    const perp = Math.abs(dx * dir.y - dy * dir.x);
    const dBall = Math.hypot(dx, dy);
    const heavy = isYou && charge >= 0.75;
    if (heavy) {
      if (dBall <= 25) {
        blocked = true;
        break;
      }
    } else if (perp <= SHOOT.blockRange && along > -5 && along < 200) {
      blocked = true;
      break;
    }
  }
  if (blocked) {
    angle += (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.4);
    power *= SHOOT.blockPowerScale;
    match.events.push({ type: 'block', side });
  }
  ball.owner = null;
  ball.vx = Math.cos(angle) * Math.min(power, BALL.maxSpeed);
  ball.vy = Math.sin(angle) * Math.min(power, BALL.maxSpeed);
  ball.lastShooter = side;
  // 出脚后不设穿人窗口：球一碰防守队员就正常偏转一次（见下面偏转块的
  // 脱离时间），防守强度靠站位不靠穿人。ignoreTimer 只由偏转触发。
  if (isYou) {
    match.stats.youShots += 1;
    match.shootCooldownYou = SHOOT.cooldownSeconds;
  } else {
    match.stats.cpuShots += 1;
    match.shootCooldownCpu = SHOOT.cooldownSeconds;
  }
  match.shotFiredThisFrame = true;
  match.hitStop = 0.065; // 出脚 65ms 顿帧
  match.events.push({ type: 'kick', side, charge });
  return true;
}

// 解围：往中路送，不计射门，不吃封堵。
function clearBall(match, side, random) {
  const ball = match.ball;
  const tx = PITCH.x + PITCH.width / 2;
  const ty = goalCenterY() + (random() - 0.5) * 220;
  const dir = norm(tx - ball.x, ty - ball.y);
  ball.owner = null;
  ball.vx = dir.x * 560;
  ball.vy = dir.y * 560;
  ball.lastShooter = side;
  // 解围也不设穿人窗口（同上，ignoreTimer 只由偏转触发）。
  match.events.push({ type: 'clear', side });
}

// 让速度矢量以加速度趋近目标速度。
function approachVelocity(e, tx, ty, accel, dt) {
  const dx = tx - e.vx;
  const dy = ty - e.vy;
  const l = Math.hypot(dx, dy);
  const step = accel * dt;
  if (l <= step || l === 0) {
    e.vx = tx;
    e.vy = ty;
  } else {
    e.vx += (dx / l) * step;
    e.vy += (dy / l) * step;
  }
}

function clampToPitch(e) {
  e.x = clamp(e.x, PITCH.x + e.radius, PITCH.x + PITCH.width - e.radius);
  e.y = clamp(e.y, PITCH.y + e.radius, PITCH.y + PITCH.height - e.radius);
}

export function stepMatch(match, input, dt, random) {
  const rnd = random || match.random;
  if (match.state === STATES.MENU || match.state === STATES.FULL_TIME) return;
  match.events = [];
  if (match.hitStop > 0) {
    match.hitStop -= dt;
    return;
  }
  if (match.shake > 0) match.shake = Math.max(0, match.shake - dt * 30);

  if (match.state === STATES.KICKOFF) {
    match.freezeTimer -= dt;
    if (match.freezeTimer <= 0) {
      match.state = STATES.PLAYING;
      match.protectTimer = match.kickoffTeam === 'you' ? KICKOFF_PROTECT_SECONDS : 0;
    }
    return;
  }
  if (match.state === STATES.GOAL) {
    match.goalTimer -= dt;
    if (match.goalTimer <= 0) {
      if (match.timeLeft <= 0) finishMatch(match);
      else placeKickoff(match, match.goalScorer === 'you' ? 'cpu' : 'you');
    }
    return;
  }
  if (match.state !== STATES.PLAYING) return;

  // --- 时钟 ---
  match.elapsed += dt;
  match.timeLeft = Math.max(0, MATCH_SECONDS - match.elapsed);
  match.shotFiredThisFrame = false;
  if (match.timeLeft <= 0) {
    finishMatch(match);
    return;
  }

  // --- 计时器 ---
  if (match.shootCooldownYou > 0) match.shootCooldownYou -= dt;
  if (match.shootCooldownCpu > 0) match.shootCooldownCpu -= dt;
  if (match.tackleCooldown > 0) match.tackleCooldown -= dt;
  if (match.challengeCooldown > 0) match.challengeCooldown -= dt;
  if (match.protectTimer > 0) match.protectTimer -= dt;
  if (match.playerStun > 0) match.playerStun -= dt;
  if (match.aiStun > 0) match.aiStun -= dt;
  if (match.shieldTimer > 0) match.shieldTimer -= dt;
  if (match.ball.ignoreTimer > 0) match.ball.ignoreTimer -= dt;
  if (match.keeperYouSaveCd > 0) match.keeperYouSaveCd -= dt;
  if (match.keeperCpuSaveCd > 0) match.keeperCpuSaveCd -= dt;

  const p = match.player;
  const aiEnt = match.cpu;
  const ball = match.ball;
  const move = (input && input.move) || { x: 0, y: 0 };
  const sprinting = !!(input && input.sprint);
  const shootHeld = !!(input && input.shoot);

  // --- 玩家移动（带惯性）与体力 ---
  const moving = Math.hypot(move.x, move.y) > 0.01;
  if (moving) {
    p.facingX = move.x / Math.hypot(move.x, move.y);
    p.facingY = move.y / Math.hypot(move.x, move.y);
  }
  const wantSprint = sprinting && moving && p.stamina > 0 && !match.sprintLocked;
  if (wantSprint) {
    p.stamina -= PLAYER.staminaDrainPerSecond * dt;
    if (p.stamina <= 0) {
      p.stamina = 0;
      match.sprintLocked = true;
    }
  } else {
    p.stamina += PLAYER.staminaRegenPerSecond * dt;
    if (p.stamina > PLAYER.staminaMax) p.stamina = PLAYER.staminaMax;
    if (match.sprintLocked && p.stamina >= PLAYER.staminaResumeAt) match.sprintLocked = false;
  }
  // 护球变向：带球时突然反向，给 0.6 秒护球窗口，更难被断。
  if (ball.owner === 'you' && moving) {
    const dot = move.x * match.prevMoveX + move.y * match.prevMoveY;
    if (dot < -0.5) match.shieldTimer = SHIELD_SECONDS;
  }
  match.prevMoveX = move.x;
  match.prevMoveY = move.y;
  if (match.playerStun <= 0) {
    const speed = PLAYER.speed * (wantSprint ? PLAYER.sprintMultiplier : 1) * (match.charging ? 0.85 : 1);
    const accel = moving ? PLAYER_ACCEL : PLAYER_DECEL;
    approachVelocity(p, move.x * speed, move.y * speed, accel, dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    clampToPitch(p);
  } else {
    approachVelocity(p, 0, 0, PLAYER_DECEL, dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    clampToPitch(p);
  }

  // --- 玩家射门：按住蓄力（头顶蓄力条），松开朝蓄力开始时锁定的方向出脚 ---
  if (ball.owner === 'you' && match.playerStun <= 0 && match.shootCooldownYou <= 0) {
    if (shootHeld) {
      if (!match.charging) {
        match.charging = true;
        match.chargeTime = 0;
        match.aimLock = moving ? { x: move.x, y: move.y } : null;
      }
      match.chargeTime += dt;
      if (match.chargeTime >= CHARGE_FULL_SECONDS) {
        fireShot(match, 'you', 1, match.aimLock, rnd);
        match.charging = false;
        match.chargeTime = 0;
      }
    } else if (match.charging) {
      const charge = clamp(match.chargeTime / CHARGE_FULL_SECONDS, 0, 1);
      fireShot(match, 'you', charge, match.aimLock, rnd);
      match.charging = false;
      match.chargeTime = 0;
    }
  } else if (!shootHeld) {
    match.charging = false;
    match.chargeTime = 0;
  }

  // --- AI：决策（ai.js）+ 移动 + 射门/解围/抢断 ---
  updateAI(match, dt, rnd);
  const intent = match.aiIntent;
  if (match.aiStun <= 0) {
    const aiSpeed = AI.speed * (intent.sprint ? AI.sprintMultiplier : 1);
    approachVelocity(aiEnt, intent.move.x * aiSpeed, intent.move.y * aiSpeed, AI_ACCEL, dt);
    aiEnt.x += aiEnt.vx * dt;
    aiEnt.y += aiEnt.vy * dt;
    clampToPitch(aiEnt);
    if (Math.hypot(intent.move.x, intent.move.y) > 0.01) {
      const l = Math.hypot(intent.move.x, intent.move.y);
      aiEnt.facingX = intent.move.x / l;
      aiEnt.facingY = intent.move.y / l;
    }
  } else {
    approachVelocity(aiEnt, 0, 0, PLAYER_DECEL, dt);
    aiEnt.x += aiEnt.vx * dt;
    aiEnt.y += aiEnt.vy * dt;
    clampToPitch(aiEnt);
  }
  if (intent.clear && ball.owner === 'cpu') {
    clearBall(match, 'cpu', rnd);
  } else if (intent.shoot && ball.owner === 'cpu' && match.shootCooldownCpu <= 0) {
    fireShot(match, 'cpu', 1, { x: intent.aimX, y: intent.aimY }, rnd);
  }
  // AI 抢断：贴身 40px 内、冷却好、开球保护期外才下脚；自家门前走廊里不下脚。
  if (
    intent.tackle &&
    ball.owner === 'you' &&
    match.tackleCooldown <= 0 &&
    match.protectTimer <= 0 &&
    match.playerStun <= 0 &&
    dist(aiEnt, ball) <= AI.tackleRange
  ) {
    const inOwnCorridor = ball.x < PITCH.x + 200 && Math.abs(ball.y - goalCenterY()) < 80;
    if (!inOwnCorridor) {
      let chance = AI.tackleSuccessChance;
      if (match.shieldTimer > 0) chance *= 0.4;
      else if (Math.hypot(p.vx, p.vy) < 30) chance *= 0.6;
      match.tackleCooldown = AI.tackleCooldownSeconds;
      if (rnd() < chance) {
        const pop = norm(ball.x - aiEnt.x, ball.y - aiEnt.y);
        ball.owner = null;
        ball.vx = pop.x * 180 + (rnd() - 0.5) * 120;
        ball.vy = pop.y * 180 + (rnd() - 0.5) * 120;
        ball.lastShooter = 'cpu';
        match.playerStun = STUN_SECONDS;
        match.charging = false;
        match.events.push({ type: 'tackle', side: 'cpu' });
      } else {
        match.aiStun = 0.25; // 下脚落空，自己顿一下
      }
    }
  }
  // 玩家贴身压迫：AI 带球时玩家撞到球，球被捅松（挑战成功），不是自动断下。
  if (
    ball.owner === 'cpu' &&
    match.challengeCooldown <= 0 &&
    match.protectTimer <= 0 &&
    dist(p, ball) < PLAYER.radius + BALL.radius
  ) {
    const pop = norm(ball.x - p.x, ball.y - p.y);
    ball.owner = null;
    ball.vx = pop.x * 140 + (rnd() - 0.5) * 80;
    ball.vy = pop.y * 140 + (rnd() - 0.5) * 80;
    ball.lastShooter = 'you';
    match.challengeCooldown = 0.8;
  }

  // --- 门将 ---
  updateKeeper(match, match.keeperYou, true, dt, rnd);
  updateKeeper(match, match.keeperCpu, false, dt, rnd);

  // --- 身体对抗：球员、门将互相不能穿过。门将重心稳，被推开得少。
  // 队友之间不互相顶位（否则 AI 站射门线路时会把自家门将挤出门前）。
  separateBodies(match.player, match.cpu, 0.5, 0.5);
  separateBodies(match.player, match.keeperCpu, 0.8, 0.2);
  separateBodies(match.cpu, match.keeperYou, 0.8, 0.2);
  clampToPitch(match.player);
  clampToPitch(match.cpu);
  clampKeeperZone(match.keeperYou, true);
  clampKeeperZone(match.keeperCpu, false);

  // --- 球 ---
  if (ball.owner === 'you') {
    ball.x = p.x + p.facingX * 22;
    ball.y = p.y + p.facingY * 22;
    ball.vx = p.vx;
    ball.vy = p.vy;
  } else if (ball.owner === 'cpu') {
    ball.x = aiEnt.x + aiEnt.facingX * 22;
    ball.y = aiEnt.y + aiEnt.facingY * 22;
    ball.vx = aiEnt.vx;
    ball.vy = aiEnt.vy;
  } else {
    // 自由球：自然减速，靠边线有额外刹车（距门线 90px 内不刹停，见改动一）。
    let damp = Math.exp(-BALL_DAMPING * dt);
    const nearEdge = ball.y < PITCH.y + EDGE_BAND || ball.y > PITCH.y + PITCH.height - EDGE_BAND;
    const clearOfGoalLine = ball.x > leftLine() + GOAL_LINE_CLEAR && ball.x < rightLine() - GOAL_LINE_CLEAR;
    if (nearEdge && clearOfGoalLine) damp *= Math.exp(-EDGE_BRAKE * dt);
    ball.vx *= damp;
    ball.vy *= damp;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    const speed = Math.hypot(ball.vx, ball.vy);

    // 进球：球整体越过门线且在门嘴范围内。
    if (ball.x - BALL.radius <= leftLine() && ball.y >= mouthTop() && ball.y <= mouthBottom()) {
      onGoal(match, 'cpu');
      return;
    }
    if (ball.x + BALL.radius >= rightLine() && ball.y >= mouthTop() && ball.y <= mouthBottom()) {
      onGoal(match, 'you');
      return;
    }
    // 边线反弹（门框外）。
    if (ball.y - BALL.radius < PITCH.y) {
      ball.y = PITCH.y + BALL.radius;
      ball.vy = Math.abs(ball.vy) * 0.55;
    }
    if (ball.y + BALL.radius > PITCH.y + PITCH.height) {
      ball.y = PITCH.y + PITCH.height - BALL.radius;
      ball.vy = -Math.abs(ball.vy) * 0.55;
    }
    if (ball.x - BALL.radius < leftLine()) {
      ball.x = leftLine() + BALL.radius;
      ball.vx = Math.abs(ball.vx) * 0.55;
    }
    if (ball.x + BALL.radius > rightLine()) {
      ball.x = rightLine() - BALL.radius;
      ball.vx = -Math.abs(ball.vx) * 0.55;
    }

    // 门将碰球：扑救/挡下后往中路弹出（解围朝中场）。扑救半径 27 是身体挡球
    // 半径 25（门将 14 + 球 11）加扑救伸展；慢球直接没收再大脚开出去。
    for (const [keeper, isYou, saveCdKey, diveKey] of [
      [match.keeperYou, true, 'keeperYouSaveCd', 'keeperYouDive'],
      [match.keeperCpu, false, 'keeperCpuSaveCd', 'keeperCpuDive'],
    ]) {
      if (match[saveCdKey] > 0) continue;
      const reach = KEEPER.radius + BALL.radius + (match[diveKey] > 0 ? KEEPER.diveReach : 0);
      if (dist(keeper, ball) > reach) continue;
      const towardGoal = isYou ? ball.vx < 0 : ball.vx > 0;
      const ballSpeed = Math.hypot(ball.vx, ball.vy);
      if (towardGoal && ballSpeed > 150) {
        if (isYou) match.stats.youSaves += 1;
        else match.stats.cpuSaves += 1;
        match.events.push({ type: 'save', side: isYou ? 'you' : 'cpu' });
      }
      const out = norm(PITCH.x + PITCH.width / 2 - ball.x, goalCenterY() - ball.y);
      const clearSpeed = Math.max(KEEPER.clearMinSpeed, ballSpeed * 0.45);
      ball.vx = out.x * clearSpeed;
      ball.vy = out.y * clearSpeed;
      ball.x = keeper.x + out.x * (reach + 2);
      ball.y = keeper.y + out.y * (reach + 2);
      match[saveCdKey] = KEEPER.saveCooldownSeconds;
      break;
    }

    // 自由球归属：慢球谁贴身谁拿；快球撞身体会偏转，不直接没收。
    // 偏转只吃一次接触：偏转后给球 0.15 秒脱离时间，期间不再重复偏转。
    // 否则球贴着防守队员身体每帧都偏转一次（实测一脚能偏 2–5 次），
    // 速度被 0.85 连乘、方向被反复扭，射门就全死了。出脚后不设穿人窗口，
    // 球一碰防守队员就正常偏转一次，防守强度靠站位不靠穿人。
    if (ball.owner === null) {
      const dp = dist(p, ball);
      const da = dist(aiEnt, ball);
      const sp = Math.hypot(ball.vx, ball.vy);
      if (sp > 350 && ball.ignoreTimer <= 0) {
        for (const e of [p, aiEnt]) {
          if (e === (ball.lastShooter === 'you' ? p : ball.lastShooter === 'cpu' ? aiEnt : null)) continue;
          if (dist(e, ball) < e.radius + BALL.radius) {
            // 擦身偏转：球撞上防守队员身体后轻微折向、稍减速；
            // 折向要小（±14°、0.85 倍速），否则站在射门线路上的 AI
            // 会挡下几乎所有射门、比赛进不了球。
            const ang = Math.atan2(ball.vy, ball.vx) + (random() * 2 - 1) * 0.25;
            const ns = sp * 0.85;
            ball.vx = Math.cos(ang) * ns;
            ball.vy = Math.sin(ang) * ns;
            ball.ignoreTimer = 0.15; // 脱离时间：球离开身体前不再重复偏转
            break;
          }
        }
      } else if (sp < 400) {
        if (dp < BALL.dribbleDistance && dp <= da) ball.owner = 'you';
        else if (da < BALL.dribbleDistance) ball.owner = 'cpu';
      }
    }
  }
  // 带球时球不越出边线：球员贴线带球，球夹在球员与边线之间，不直接越过门线。
  if (ball.owner !== null) {
    ball.x = clamp(ball.x, PITCH.x + BALL.radius, PITCH.x + PITCH.width - BALL.radius);
    ball.y = clamp(ball.y, PITCH.y + BALL.radius, PITCH.y + PITCH.height - BALL.radius);
    // 门将没收：带球撞进门将身体范围（14+11）会被门将按住，没收后往中路解围。
    // 否则球员可以把球扛过门将、贴着门线起脚，门将连碰球的机会都没有。
    // 没收不吃扑救冷却：刚扑完一个球、马上又有人把球带到脸上，门将照样能按住。
    for (const [keeper, isYou, saveKey, saveCdKey, diveKey] of [
      [match.keeperYou, true, 'youSaves', 'keeperYouSaveCd', 'keeperYouDive'],
      [match.keeperCpu, false, 'cpuSaves', 'keeperCpuSaveCd', 'keeperCpuDive'],
    ]) {
      // 扑救中（扑向带球人）手臂伸出 12px，够得更远。
      const reach = KEEPER.radius + BALL.radius + (match[diveKey] > 0 ? KEEPER.diveReach : 0);
      if (dist(keeper, ball) < reach) {
        ball.owner = null;
        const dir = norm(PITCH.x + PITCH.width / 2 - ball.x, goalCenterY() - ball.y);
        ball.vx = dir.x * KEEPER.clearMinSpeed;
        ball.vy = dir.y * KEEPER.clearMinSpeed;
        match.stats[saveKey] += 1;
        match[saveCdKey] = KEEPER.saveCooldownSeconds;
        match.events.push({ type: 'save', side: isYou ? 'you' : 'cpu' });
        break;
      }
    }
  }
}

// 两具身体重叠时沿连线推开，按权重分摊。
function separateBodies(a, b, aWeight, bWeight) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = a.radius + b.radius;
  if (d >= min || d === 0) return;
  const nx = dx / d;
  const ny = dy / d;
  const overlap = min - d;
  a.x -= nx * overlap * aWeight;
  a.y -= ny * overlap * aWeight;
  b.x += nx * overlap * bWeight;
  b.y += ny * overlap * bWeight;
}

// 门将被推出去后拉回自家门前一带（迎出范围以内）。
function clampKeeperZone(keeper, isYou) {
  const homeX = isYou ? leftLine() + KEEPER.homeOffset : rightLine() - KEEPER.homeOffset;
  if (isYou) keeper.x = clamp(keeper.x, homeX - 10, homeX + KEEPER.stepOutMax + 6);
  else keeper.x = clamp(keeper.x, homeX - (KEEPER.stepOutMax + 6), homeX + 10);
  keeper.y = clamp(keeper.y, PITCH.y + keeper.radius, PITCH.y + PITCH.height - keeper.radius);
}

// 门将：跟球 y（带反应延迟与误差），球在门框带之外可迎出，门框高度带内
// 贴线时守住门线不迎出（第 8 轮改动二）。来球快且朝门来时扑救。
function updateKeeper(match, keeper, isYou, dt, random) {
  const ball = match.ball;
  const cy = goalCenterY();
  const homeX = isYou ? leftLine() + KEEPER.homeOffset : rightLine() - KEEPER.homeOffset;
  const react = isYou ? KEEPER.reactSeconds : KEEPER.reactSecondsCpu;
  const error = isYou ? KEEPER.trackError : KEEPER.trackErrorCpu;
  const speed = isYou ? KEEPER.speed : KEEPER.speedCpu;
  const reactKey = isYou ? 'keeperYouReact' : 'keeperCpuReact';
  const targetKey = isYou ? 'keeperYouTargetY' : 'keeperCpuTargetY';
  const diveKey = isYou ? 'keeperYouDive' : 'keeperCpuDive';
  const diveXKey = isYou ? 'keeperYouDiveX' : 'keeperCpuDiveX';
  const diveYKey = isYou ? 'keeperYouDiveY' : 'keeperCpuDiveY';

  const errorKey = isYou ? 'keeperYouError' : 'keeperCpuError';
  match[reactKey] -= dt;
  if (match[reactKey] <= 0) {
    // 读球路：自由球朝门飞来时，预判它到门线时的 y（带反应误差）。
    // 带球时不预判：球速等于持球人速度，身体碰撞和转向会让球速抖动，
    // 预判会把门将带偏（实测会把门将带到 374 而球在 342）；带球直接跟球 y。
    // 只预判快球：慢球远射（<400）门将只跟当前球 y，读不到远角落点，
    // 远射才有机会进；快球才值得预判落点。
    let aimY = ball.y;
    const ballSpeed = Math.hypot(ball.vx, ball.vy);
    const towardGoal = isYou ? ball.vx < -80 : ball.vx > 80;
    if (ball.owner === null && towardGoal && ballSpeed > 400) {
      const goalX = isYou ? leftLine() : rightLine();
      const t = (goalX - ball.x) / ball.vx;
      if (t > 0) aimY = ball.y + ball.vy * t;
    }
    match[targetKey] = clamp(aimY + (random() * 2 - 1) * error, PITCH.y + 20, PITCH.y + PITCH.height - 20);
    match[reactKey] = react;
  }

  // 扑救触发：自由球朝门飞来、速度够快、预判落点在门嘴附近。
  const ballSpeed = Math.hypot(ball.vx, ball.vy);
  const towardGoal = isYou ? ball.vx < -80 : ball.vx > 80;
  const goalDistX = isYou ? ball.x - leftLine() : rightLine() - ball.x;
  const goalX = isYou ? leftLine() : rightLine();
  let crossY = ball.y;
  if (towardGoal && ball.vx !== 0) {
    const t = (goalX - ball.x) / ball.vx;
    if (t > 0) crossY = ball.y + ball.vy * t;
  }
  // 扑救触发：自由球朝门飞来、速度够快、预判落点在门嘴附近。
  // 只在球快到门前时扑，远处慢球靠站位跟踪；扑向预判的过线点。
  // 射门可以打断正在进行的扑向带球人的扑救：持球人出脚瞬间，
  // 门将必须改扑预判的过线点，否则会扑向球的旧位置、眼睁睁看球飞过去。
  const timeToLine = towardGoal && ball.vx !== 0 ? goalDistX / Math.abs(ball.vx) : Infinity;
  if (
    ball.owner === null &&
    towardGoal &&
    ballSpeed > 250 &&
    goalDistX < 300 &&
    timeToLine < 0.7 &&
    Math.abs(crossY - cy) < PITCH.goalMouth / 2 + 40
  ) {
    match[diveKey] = 0.35;
    match[diveXKey] = goalX + (isYou ? 8 : -8);
    match[diveYKey] = clamp(crossY, PITCH.y + 20, PITCH.y + PITCH.height - 20);
  } else if (
    match[diveKey] <= 0 &&
    ball.owner === (isYou ? 'cpu' : 'you') &&
    goalDistX < 150 &&
    dist(keeper, ball) < 70
  ) {
    // 扑向带球人：持球人贴到门前 70px 内，门将扑上去按球（扑救速度 340、
    // 扑救半径 37），否则站位跟踪永远差 25–30px、够不着没收。
    match[diveKey] = 0.35;
    match[diveXKey] = ball.x;
    match[diveYKey] = ball.y;
  }

  let tx;
  let ty = match[targetKey];
  if (match[diveKey] > 0) {
    match[diveKey] -= dt;
    tx = match[diveXKey];
    ty = match[diveYKey];
    const d = norm(tx - keeper.x, ty - keeper.y);
    const dd = Math.hypot(tx - keeper.x, ty - keeper.y);
    const sp = Math.min(KEEPER.diveSpeed, dd / Math.max(dt, 1e-4));
    keeper.vx = d.x * sp;
    keeper.vy = d.y * sp;
  } else {
    // 迎出：球在门框带之外（|y-342| > 55）且距门 170 内，最多迎出 16px；
    // 球在门框高度带内贴线（距门线 < 140）时守住门线。
    // 持球人突到门前 120px 内时，门将迎上去封堵：只站门线的话，
    // 球到门将身前 20 多 px 处门将就够不着（身体半径 25），会被贴线起脚。
    // 迎到球门线内侧 6px 处，身体刚好能按住球，最多迎出 48px。
    const inMouthBand = Math.abs(ball.y - cy) <= PITCH.goalMouth / 2;
    const nearLine = goalDistX < 140;
    const moveSpeed = speed;
    const canStepOut = !inMouthBand || !nearLine;
    const rushOut = ball.owner === (isYou ? 'cpu' : 'you') && goalDistX < 120;
    if (rushOut) {
      tx = clamp(ball.x + (isYou ? -6 : 6), homeX - 48, homeX + 10);
    } else if (canStepOut && goalDistX < KEEPER.stepOutDistance && Math.abs(ball.y - cy) > 40) {
      tx = isYou ? homeX + KEEPER.stepOutMax : homeX - KEEPER.stepOutMax;
    } else {
      tx = homeX;
    }
    const d = norm(tx - keeper.x, ty - keeper.y);
    const dd = Math.hypot(tx - keeper.x, ty - keeper.y);
    const sp = Math.min(moveSpeed, dd / Math.max(dt, 1e-4));
    keeper.vx = d.x * sp;
    keeper.vy = d.y * sp;
  }
  keeper.x += keeper.vx * dt;
  keeper.y += keeper.vy * dt;
  if (match[diveKey] > 0) {
    // 扑救中不锁在家门口，让门将扑出去；只别出界。
    keeper.x = clamp(keeper.x, PITCH.x + keeper.radius, PITCH.x + PITCH.width - keeper.radius);
  } else if (isYou) {
    keeper.x = clamp(keeper.x, homeX - 10, homeX + KEEPER.stepOutMax + 6);
  } else {
    keeper.x = clamp(keeper.x, homeX - (KEEPER.stepOutMax + 6), homeX + 10);
  }
  keeper.y = clamp(keeper.y, PITCH.y + keeper.radius, PITCH.y + PITCH.height - keeper.radius);
}
