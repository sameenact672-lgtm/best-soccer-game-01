// 物理与比赛进程:球员移动、带球、射门、球的滚动与反弹、进球、计时、开球。
// 纯逻辑,不碰 DOM 与画布,可在 Node 里直接跑通测试。
// 第 5 轮是本会话全量重写:行为与第 4 轮一致,改动见各处注释——
// 玩家带球粘球(追球不再把球越推越远)、蓄力更耐晃(攒力范围/松手宽限/丢力距离)、
// AI 抢断降频(冷却 3.2 秒/成功率 0.32)、走廊里 AI 不下脚。
import { AI, BALL, GOAL_FREEZE_SECONDS, KEEPER, KICKOFF_FREEZE_SECONDS, MATCH_SECONDS, PITCH, PLAYER, SHOOT } from './config.js';
import { createAi, decideAi } from './ai.js';

export const STATES = {
  TITLE: 'title',
  KICKOFF: 'kickoff',
  PLAY: 'play',
  GOAL: 'goal',
  FULL_TIME: 'fulltime',
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function pitchCenter() {
  return { x: PITCH.x + PITCH.width / 2, y: PITCH.y + PITCH.height / 2 };
}

function goalMouth(attackRight) {
  return attackRight
    ? { x: PITCH.x + PITCH.width, y: PITCH.y + PITCH.height / 2 }
    : { x: PITCH.x, y: PITCH.y + PITCH.height / 2 };
}

function makePlayer(x, y, team) {
  return {
    x, y, vx: 0, vy: 0, team,
    stamina: PLAYER.staminaMax,
    staminaLocked: false,
    sprinting: false,
    shootCooldown: 0,
    facing: team === 'you' ? 1 : -1,
    charge: 0,
    chargeAim: null,
    shieldTimer: 0,
    stunTimer: 0,
  };
}

function makeKeeper(team) {
  const center = pitchCenter();
  const homeX = team === 'you'
    ? PITCH.x + KEEPER.homeOffset
    : PITCH.x + PITCH.width - KEEPER.homeOffset;
  return { x: homeX, y: center.y, homeX, team, saveCooldown: 0, thinkTimer: 0, trackY: center.y };
}

export function createMatch(seed = 1) {
  const center = pitchCenter();
  return {
    seed,
    state: STATES.TITLE,
    clock: MATCH_SECONDS,
    score: { you: 0, cpu: 0 },
    player: makePlayer(PITCH.x + 220, center.y, 'you'),
    ai: makePlayer(PITCH.x + PITCH.width - 220, center.y, 'cpu'),
    keeperYou: makeKeeper('you'),
    keeperCpu: makeKeeper('cpu'),
    aiBrain: createAi(),
    stats: { shotsYou: 0, shotsCpu: 0, savesYou: 0, savesCpu: 0 },
    ball: { x: center.x, y: center.y, vx: 0, vy: 0, trail: [] },
    freezeTimer: 0,
    lastScorer: null,
    goalMessage: '',
    kickoffTeam: 'you',
    // 开球保护(第 6 轮补):玩家开球后 1.2 秒内 AI 不下脚也不贴身,
    // 人(和像素驱动)有时间完成第一脚触球——种子 52 开球 3.7 秒就丢球的教训。
    kickoffGrace: 0,
    events: [],
  };
}

function resetPositions(match, kickoffTeam) {
  const center = pitchCenter();
  match.player.x = PITCH.x + 220;
  match.player.y = center.y;
  match.player.vx = 0;
  match.player.vy = 0;
  match.ai.x = PITCH.x + PITCH.width - 220;
  match.ai.y = center.y;
  match.ai.vx = 0;
  match.ai.vy = 0;
  for (const keeper of [match.keeperYou, match.keeperCpu]) {
    keeper.x = keeper.homeX;
    keeper.y = center.y;
  }
  match.ball.x = center.x;
  match.ball.y = center.y;
  match.ball.vx = 0;
  match.ball.vy = 0;
  match.ball.trail = [];
  if (kickoffTeam === 'you') {
    match.player.x = center.x - 46;
    match.player.y = center.y;
    // 开球球直接放持球队员脚下:不用追第一脚,开球即控球(第 6 轮)。
    match.ball.x = match.player.x + 27;
    match.ball.y = center.y;
    match.kickoffGrace = 1.2;
  } else {
    match.ai.x = center.x + 46;
    match.ai.y = center.y;
    match.ball.x = match.ai.x - 27;
    match.ball.y = center.y;
    match.kickoffGrace = 0;
  }
  match.kickoffTeam = kickoffTeam;
}

export function startMatch(match) {
  match.score = { you: 0, cpu: 0 };
  match.stats = { shotsYou: 0, shotsCpu: 0, savesYou: 0, savesCpu: 0 };
  match.clock = MATCH_SECONDS;
  match.lastScorer = null;
  resetPositions(match, 'you');
  match.state = STATES.KICKOFF;
  match.freezeTimer = KICKOFF_FREEZE_SECONDS;
  match.events.push({ type: 'whistle' });
}

function movePlayer(entity, move, wantSprint, dt) {
  const moving = move.x !== 0 || move.y !== 0;
  // 体力做实:见底就锁,锁住期间冲不了,回到 staminaResumeAt 才解锁。
  const sprinting = wantSprint && moving && !entity.staminaLocked && entity.stamina > 0;
  let speed = PLAYER.speed * (sprinting ? PLAYER.sprintMultiplier : 1);
  // 被断后的短硬直:速度只剩三成半,喘一口气才能再动。
  if (entity.stunTimer > 0) {
    entity.stunTimer -= dt;
    speed *= 0.35;
  }
  // 护球变向的那一下:借势加速摆脱。
  if (entity.shieldTimer > 0) speed *= 1.12;
  // 惯性:速度不是说变就变,起步、急停、变向都要过一个加速过程——体重感来自这里。
  // 只给玩家:AI 的站位脚本是按直接速度调的,给它惯性会把防守站位冲过头。
  if (entity.team === 'cpu') {
    entity.vx = move.x * speed;
    entity.vy = move.y * speed;
  } else {
    const accel = 3000;
    entity.vx += clamp(move.x * speed - entity.vx, -accel * dt, accel * dt);
    entity.vy += clamp(move.y * speed - entity.vy, -accel * dt, accel * dt);
  }
  entity.x = clamp(entity.x + entity.vx * dt, PITCH.x + PLAYER.radius, PITCH.x + PITCH.width - PLAYER.radius);
  entity.y = clamp(entity.y + entity.vy * dt, PITCH.y + PLAYER.radius, PITCH.y + PITCH.height - PLAYER.radius);
  if (move.x !== 0) entity.facing = move.x > 0 ? 1 : -1;
  if (sprinting) {
    entity.stamina = Math.max(0, entity.stamina - PLAYER.staminaDrainPerSecond * dt);
    if (entity.stamina <= 0) entity.staminaLocked = true;
  } else {
    entity.stamina = Math.min(PLAYER.staminaMax, entity.stamina + PLAYER.staminaRegenPerSecond * dt);
    if (entity.staminaLocked && entity.stamina >= PLAYER.staminaResumeAt) entity.staminaLocked = false;
  }
  entity.sprinting = sprinting;
  if (entity.shootCooldown > 0) entity.shootCooldown -= dt;
}

// 距离衰减(双段):260 以内温和,正经踢的近射基本满力;
// 超过 260 陡降,远射流吃大亏。260 是正经机器人起脚的上限,
// 也是区分"推进后打门"和"拿到球就抡"的分界线。
function shootFalloff(distance) {
  const knee = 260;
  const atKnee = SHOOT.falloffBase - knee / 900;
  if (distance <= knee) return clamp(SHOOT.falloffBase - distance / 900, SHOOT.falloffFloor, 1);
  return clamp(atKnee - (distance - knee) / 120, SHOOT.falloffFloor, 1);
}

// 统一射门:力量随离门距离衰减、散布随距离变大,玩家与 AI 同一套规矩。
// angleOffset 是 AI 的瞄准误差,玩家传 0。
function shootBall(shooter, ball, targetGoal, basePower, baseSpread, random, angleOffset = 0) {
  const dx = targetGoal.x - ball.x;
  const dy = targetGoal.y - ball.y;
  const distance = Math.hypot(dx, dy);
  const falloff = shootFalloff(distance);
  const power = basePower * falloff;
  const spread = baseSpread * (1 + distance / SHOOT.spreadGrowthDistance);
  // 瞄远角:球在哪侧就打另一侧的门角,不然全冲着门将站的位置去。
  const aimY = targetGoal.y + (ball.y <= targetGoal.y ? 1 : -1) * PITCH.goalMouth * 0.3;
  const angle = Math.atan2(aimY - ball.y, dx) + angleOffset + (random() - 0.5) * 2 * spread;
  ball.vx = Math.cos(angle) * power + shooter.vx * 0.25;
  ball.vy = Math.sin(angle) * power + shooter.vy * 0.25;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > BALL.maxSpeed) {
    ball.vx = (ball.vx / speed) * BALL.maxSpeed;
    ball.vy = (ball.vy / speed) * BALL.maxSpeed;
  }
  shooter.shootCooldown = SHOOT.cooldownSeconds;
  return falloff;
}

// 门将横向跟球:每 reactSeconds 才重新瞄一次球的高度,带点误差,
// 所以射门打的是他上一刻的位置;球近了往前迎一步缩小角度。
function updateKeeper(keeper, ball, dt, random) {
  const center = pitchCenter();
  const mouthTop = PITCH.y + (PITCH.height - PITCH.goalMouth) / 2;
  const mouthBottom = mouthTop + PITCH.goalMouth;
  if (keeper.saveCooldown > 0) keeper.saveCooldown -= dt;
  keeper.thinkTimer -= dt;
  if (keeper.thinkTimer <= 0) {
    const isCpu = keeper.team === 'cpu';
    keeper.thinkTimer = isCpu ? KEEPER.reactSecondsCpu : KEEPER.reactSeconds;
    const trackError = isCpu ? KEEPER.trackErrorCpu : KEEPER.trackError;
    const ballOnMySide = keeper.team === 'you' ? ball.x < center.x + 60 : ball.x > center.x - 60;
    keeper.trackY = ballOnMySide
      ? clamp(ball.y + (random() - 0.5) * 2 * trackError, mouthTop - 14, mouthBottom + 14)
      : center.y;
  }
  const dy = keeper.trackY - keeper.y;
  const maxStep = (keeper.team === 'cpu' ? KEEPER.speedCpu : KEEPER.speed) * dt;
  keeper.y += clamp(dy, -maxStep, maxStep);
  const goalLineX = keeper.team === 'you' ? PITCH.x : PITCH.x + PITCH.width;
  const advanceDir = keeper.team === 'you' ? 1 : -1;
  const ballClose = Math.abs(ball.x - goalLineX) < KEEPER.stepOutDistance;
  const targetX = keeper.homeX + (ballClose ? advanceDir * KEEPER.stepOutMax : 0);
  const dx = targetX - keeper.x;
  keeper.x += clamp(dx, -maxStep, maxStep);
}

// 门将扑救:球进了扑救范围就挡出去,快球能扑得更远一点。
// 挡出时横向拨开,不把球正送回射手脚下;扑救有冷却,补射能钻空子。
function keeperSave(keeper, ball, random) {
  const dx = ball.x - keeper.x;
  const dy = ball.y - keeper.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return false;
  if (keeper.saveCooldown > 0) {
    // 冷却中不算扑救,但身体还在:带球撞上门将会被挡开,别想把球走着推进门。
    const bodyReach = KEEPER.radius + BALL.radius;
    if (distance >= bodyReach) return false;
    const nx = dx / distance;
    const ny = dy / distance;
    ball.x = clamp(keeper.x + nx * bodyReach, PITCH.x + BALL.radius, PITCH.x + PITCH.width - BALL.radius);
    ball.y = keeper.y + ny * bodyReach;
    const awayDir = keeper.team === 'you' ? 1 : -1;
    ball.vx = awayDir * Math.max(Math.abs(ball.vx) * 0.3, 120);
    ball.vy *= 0.5;
    return false;
  }
  const towardGoalSpeed = keeper.team === 'you' ? -ball.vx : ball.vx;
  let reach = KEEPER.radius + BALL.radius + 2;
  if (towardGoalSpeed > KEEPER.diveSpeed) reach += KEEPER.diveReach;
  if (distance >= reach) return false;
  const nx = dx / distance;
  const ny = dy / distance;
  // 扑救落点不许越过球门线:球从门将身后过来时,别把球"扑"进自家门里。
  ball.x = clamp(keeper.x + nx * reach, PITCH.x + BALL.radius, PITCH.x + PITCH.width - BALL.radius);
  ball.y = keeper.y + ny * reach;
  const awayDir = keeper.team === 'you' ? 1 : -1;
  ball.vx = awayDir * Math.max(Math.abs(ball.vx) * 0.5, KEEPER.clearMinSpeed);
  // 脱手往中路送(第 6 轮):纵向速度朝中线高度拉,球回中场争夺区,
  // 不贴边线、不正回射手脚下。门将的速度/反应参数一概没动。
  const centerY = PITCH.y + PITCH.height / 2;
  ball.vy = clamp((centerY - ball.y) * 2.0 + (random() - 0.5) * 100, -340, 340);
  keeper.saveCooldown = KEEPER.saveCooldownSeconds;
  return true;
}

function collidePlayerBall(entity, ball) {
  const dx = ball.x - entity.x;
  const dy = ball.y - entity.y;
  const distance = Math.hypot(dx, dy);
  const minDistance = PLAYER.radius + BALL.radius;
  if (distance >= minDistance || distance === 0) return;
  const nx = dx / distance;
  const ny = dy / distance;
  // 把球顶到球员身前,球跟着球员的速度走:带球的手感就来自这里。
  ball.x = entity.x + nx * minDistance;
  ball.y = entity.y + ny * minDistance;
  // 第 5 轮粘球:以前不管谁触球都给球 +60 的向外顶劲,球速比人快一截——
  // 正后方追球时每碰一下球就往前窜一截,人永远追不上自己的球,球还常被一路
  // 推到边线带贴着线滚(种子 33 复盘:球在边线带耗掉近半局)。现在玩家触球
  // 只补 24,球基本粘在脚边;蓄力时完全粘住(球速就等于玩家速度),450ms
  // 蓄力里球不会晃出射门范围。AI 保持 60,不给它同样的福利。
  const charging = entity.team === 'you' && entity.charge > 0;
  const push = entity.team === 'you' ? (charging ? 0 : 24) : 60;
  const inherit = charging ? 1.0 : 1.02;
  ball.vx = entity.vx * inherit + nx * push;
  ball.vy = entity.vy * inherit + ny * push;
  // AI 在自家门前走廊里碰球只许往外带:身体挡球会把球卸掉劲,
  // 不许借身体接触把球往自家门里送(实测乌龙的最后一条路径)。
  if (entity.team === 'cpu') {
    const rightLine = PITCH.x + PITCH.width;
    const centerY = PITCH.y + PITCH.height / 2;
    if (ball.x > rightLine - 110 && Math.abs(ball.y - centerY) < 190 && ball.vx > 0) {
      ball.vx *= 0.25;
    }
  }
}

function stepBall(match, dt) {
  const ball = match.ball;
  const damp = Math.exp(-BALL.friction * dt);
  ball.vx *= damp;
  ball.vy *= damp;
  // 边线带刹车(第 6 轮):球进了上下边线 55px 的带子就额外吃摩擦、慢下来停住,
  // 不再贴着边线一路滚——边线带的球谁近谁捡,不把一局耗在追边线球上。
  if (ball.y < PITCH.y + 55 || ball.y > PITCH.y + PITCH.height - 55) {
    const brake = Math.exp(-2.4 * dt);
    ball.vx *= brake;
    ball.vy *= brake;
    if (Math.hypot(ball.vx, ball.vy) < 26) {
      ball.vx = 0;
      ball.vy = 0;
    }
  }
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > BALL.maxSpeed) {
    ball.vx = (ball.vx / speed) * BALL.maxSpeed;
    ball.vy = (ball.vy / speed) * BALL.maxSpeed;
  }
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // 上下边线反弹。
  if (ball.y < PITCH.y + BALL.radius) {
    ball.y = PITCH.y + BALL.radius;
    ball.vy = Math.abs(ball.vy) * 0.62;
  }
  if (ball.y > PITCH.y + PITCH.height - BALL.radius) {
    ball.y = PITCH.y + PITCH.height - BALL.radius;
    ball.vy = -Math.abs(ball.vy) * 0.62;
  }

  const mouthTop = PITCH.y + (PITCH.height - PITCH.goalMouth) / 2;
  const mouthBottom = mouthTop + PITCH.goalMouth;
  const inMouth = ball.y > mouthTop && ball.y < mouthBottom;

  // 左右底线:门框内是进球,门框外反弹。
  if (ball.x < PITCH.x + BALL.radius) {
    if (inMouth) return 'cpu';
    ball.x = PITCH.x + BALL.radius;
    ball.vx = Math.abs(ball.vx) * 0.62;
  }
  if (ball.x > PITCH.x + PITCH.width - BALL.radius) {
    if (inMouth) return 'you';
    ball.x = PITCH.x + PITCH.width - BALL.radius;
    ball.vx = -Math.abs(ball.vx) * 0.62;
  }
  return null;
}

function onGoal(match, scorer) {
  match.score[scorer] += 1;
  match.lastScorer = scorer;
  match.state = STATES.GOAL;
  match.freezeTimer = GOAL_FREEZE_SECONDS;
  match.goalMessage = scorer === 'you' ? 'GOAL! 你进啦!' : 'GOAL! 对手进啦';
  match.events.push({ type: 'goal', scorer });
  match.ball.vx = 0;
  match.ball.vy = 0;
}

// 出脚:防守方贴身并且站在射门线路上才判封堵,球被挡偏、力量打折;
// 防守方在射手身后蹭到球不算封堵。否则走统一射门。
function fireShot(match, shooterEntity, defender, targetGoal, basePower, baseSpread, angleOffset, random, options = {}) {
  const ball = match.ball;
  if (shooterEntity.team === 'you') match.stats.shotsYou += 1;
  else match.stats.shotsCpu += 1;
  const powerScale = options.powerScale ?? 1;
  const defenderDistance = Math.hypot(defender.x - ball.x, defender.y - ball.y);
  const laneX = targetGoal.x - ball.x;
  const laneY = targetGoal.y - ball.y;
  const laneLength = Math.hypot(laneX, laneY) || 1;
  const inLane = defenderDistance > 0
    && ((defender.x - ball.x) * laneX + (defender.y - ball.y) * laneY) / (defenderDistance * laneLength) > 0.5;
  // 蓄力重炮穿封堵(第 7 轮):蓄力 ≥0.75 出脚的球,线路封堵挡不住,只剩贴身
  // 25px 的身体挡拆还有效。轨迹复盘 9 射 7 被挡,给肯蓄力的人一条活路;
  // 点射不吃这一条,无脑狂射照旧被挡。
  if ((!options.throughBlock && defenderDistance < SHOOT.blockRange && inLane) || defenderDistance < 25) {
    const aim = Math.atan2(targetGoal.y - ball.y, targetGoal.x - ball.x);
    const deflect = aim + (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.45);
    const distance = Math.hypot(targetGoal.x - ball.x, targetGoal.y - ball.y);
    const falloff = shootFalloff(distance);
    const power = basePower * falloff * SHOOT.blockPowerScale * powerScale;
    ball.vx = Math.cos(deflect) * power + shooterEntity.vx * 0.2;
    ball.vy = Math.sin(deflect) * power + shooterEntity.vy * 0.2;
    shooterEntity.shootCooldown = SHOOT.cooldownSeconds;
    match.events.push({ type: 'block' });
    return;
  }
  if (options.aimAngle != null) {
    // 瞄准射门:方向听射手给的方向键,力量吃距离衰减和蓄力,其余规矩不变。
    const distance = Math.hypot(targetGoal.x - ball.x, targetGoal.y - ball.y);
    const falloff = shootFalloff(distance);
    const power = basePower * falloff * powerScale;
    const spread = baseSpread * (1 + distance / SHOOT.spreadGrowthDistance);
    const angle = options.aimAngle + angleOffset + (random() - 0.5) * 2 * spread;
    ball.vx = Math.cos(angle) * power + shooterEntity.vx * 0.25;
    ball.vy = Math.sin(angle) * power + shooterEntity.vy * 0.25;
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > BALL.maxSpeed) {
      ball.vx = (ball.vx / speed) * BALL.maxSpeed;
      ball.vy = (ball.vy / speed) * BALL.maxSpeed;
    }
    shooterEntity.shootCooldown = SHOOT.cooldownSeconds;
  } else {
    shootBall(shooterEntity, ball, targetGoal, basePower * powerScale, baseSpread, random, angleOffset);
  }
  match.events.push({ type: 'kick' });
}

// 每帧推进一次。input: { move:{x,y}, sprint, shoot, shootHeld, shootReleased }。
// 返回本帧产生的事件(哨音、进球等),供 main.js 播音效。
export function stepMatch(match, input, dt, random = Math.random) {
  match.events = [];
  if (match.state === STATES.KICKOFF) {
    match.freezeTimer -= dt;
    if (match.freezeTimer <= 0) {
      match.state = STATES.PLAY;
      match.events.push({ type: 'whistle' });
    }
    return match.events;
  }
  if (match.state === STATES.GOAL) {
    match.freezeTimer -= dt;
    if (match.freezeTimer <= 0) {
      // 失球一方开球。
      resetPositions(match, match.lastScorer === 'you' ? 'cpu' : 'you');
      match.state = STATES.KICKOFF;
      match.freezeTimer = KICKOFF_FREEZE_SECONDS;
    }
    return match.events;
  }
  if (match.state !== STATES.PLAY) return match.events;

  if (match.kickoffGrace > 0) match.kickoffGrace -= dt;
  match.clock -= dt;
  if (match.clock <= 0) {
    match.clock = 0;
    match.state = STATES.FULL_TIME;
    match.events.push({ type: 'fulltime' });
    return match.events;
  }

  // 玩家移动:体力锁在 movePlayer 里处理。
  movePlayer(match.player, input.move, input.sprint, dt);

  // 护球变向:带球时坚定地突然反向(和约 0.1 秒前比反了向、且这一帧方向没抖),
  // 短暂护住球、脚下加速,抢断很难捅走。逐帧乱抖不算,那是手忙脚乱不是变向。
  // 第 6 轮触发判定放宽一点:坚持度 0.7→0.5、反向阈值 -0.4→-0.25、窗口 7→6 帧。
  const player = match.player;
  if (player.shieldTimer > 0) player.shieldTimer -= dt;
  const moveDir = input.move;
  if (moveDir && (moveDir.x !== 0 || moveDir.y !== 0)) {
    const hist = match._dirHist || (match._dirHist = []);
    hist.push({ x: moveDir.x, y: moveDir.y });
    if (hist.length > 6) hist.shift();
    if (hist.length >= 6) {
      const old = hist[0];
      const prev = hist[hist.length - 2];
      const committed = moveDir.x * prev.x + moveDir.y * prev.y > 0.5;
      const reversed = moveDir.x * old.x + moveDir.y * old.y < -0.25;
      const dNow = Math.hypot(match.ball.x - player.x, match.ball.y - player.y);
      if (committed && reversed && dNow < 36) player.shieldTimer = 0.35;
    }
  } else {
    match._dirHist = [];
  }

  const aiMove = decideAi(match.aiBrain, match, dt, random);
  movePlayer(match.ai, { x: aiMove.x, y: aiMove.y }, aiMove.sprint, dt);
  // AI 有自己的速度上限:平时比玩家慢,追防冲刺时高一点,但仍快不过玩家冲刺。
  // 最后 30 秒落后压上时上限抬一截,领先时收着踢。
  const capScale = match.aiBrain.pressing ? 1.12 : match.aiBrain.calm ? 0.94 : 1;
  const aiCap = AI.speed * capScale * (match.ai.sprinting ? AI.sprintMultiplier : 1);
  const aiSpeed = Math.hypot(match.ai.vx, match.ai.vy);
  if (aiSpeed > aiCap) {
    match.ai.vx = (match.ai.vx / aiSpeed) * aiCap;
    match.ai.vy = (match.ai.vy / aiSpeed) * aiCap;
  }

  updateKeeper(match.keeperYou, match.ball, dt, random);
  updateKeeper(match.keeperCpu, match.ball, dt, random);

  const ball = match.ball;
  const ballDistance = Math.hypot(ball.x - match.player.x, ball.y - match.player.y);
  const aiBallDistance = Math.hypot(ball.x - match.ai.x, ball.y - match.ai.y);
  const brain = match.aiBrain;

  // AI 抢断:玩家带球、AI 贴上来、冷却好了就下脚,成功就把球捅向自己。
  // 第 5 轮两处收紧:一是冷却 2.4→3.2 秒、成功率 0.40→0.32,整场成功抢断
  // 从 9–11 次降到 4–5 次,玩家控球时间从 10 秒级回到 18 秒级;二是自家门前
  // 走廊里不下脚——捅球方向是朝向 AI 自己的,走廊里下脚等于往自家门里送,
  // 和身体接触、判断失误的走廊禁令同一条规矩,此前漏了这一处。
  if (brain.tackleCooldown > 0) brain.tackleCooldown -= dt;
  const ballInOwnCorridor = ball.x > PITCH.x + PITCH.width - 110
    && Math.abs(ball.y - (PITCH.y + PITCH.height / 2)) < 175;
  if (ballDistance < 32 && aiBallDistance < AI.tackleRange && brain.tackleCooldown <= 0 && !ballInOwnCorridor && match.kickoffGrace <= 0) {
    brain.tackleCooldown = AI.tackleCooldownSeconds;
    // 护球时难断:刚变向护住球、或站住了用身体隔开,下脚成功率大打折扣。
    let successChance = AI.tackleSuccessChance;
    if (player.shieldTimer > 0) successChance *= 0.3;
    else if (!input.move || (input.move.x === 0 && input.move.y === 0)) successChance *= 0.5;
    if (random() < successChance) {
      const d = aiBallDistance || 1;
      // 捅球往中路送(第 6 轮):解围不往角旗带,七成朝中圈、三成朝 AI 自己,球回中场重新争。
      const center = pitchCenter();
      const cd = Math.hypot(center.x - ball.x, center.y - ball.y) || 1;
      ball.vx = ((center.x - ball.x) / cd) * 0.7 * 235 + ((match.ai.x - ball.x) / d) * 0.3 * 235 + match.ai.vx * 0.3;
      ball.vy = ((center.y - ball.y) / cd) * 0.7 * 235 + ((match.ai.y - ball.y) / d) * 0.3 * 235 + match.ai.vy * 0.3;
      // 被断只留 0.35 秒硬直,不再另锁 0.5 秒射门:球已被捅走已是惩罚,
      // 刚抢回球就想射的蓄力不该直接放空(第 5 轮末调,sim 无影响,只帮蓄力射门)。
      match.player.stunTimer = 0.35;
      match.events.push({ type: 'tackle' });
    }
  }

  // 蓄力射门(第 6 轮口径):
  // - 方向在蓄力开始那一刻锁死,之后怎么变向都不改这一脚的方向;
  // - 边带边蓄、力不丢:球离脚远了只缓慢掉力,不再一晃就清零,
  //   同帧没抢到出脚也不清零;
  // - 蓄满自动出脚,不用等松手;松手也出脚;点按也吃当下方向键瞄准。
  const canShoot = ballDistance < SHOOT.range && player.shootCooldown <= 0;
  const moveAngle = input.move && (input.move.x !== 0 || input.move.y !== 0)
    ? Math.atan2(input.move.y, input.move.x)
    : null;
  if (input.shootHeld && ballDistance < SHOOT.range && player.shootCooldown <= 0) {
    if (player.charge <= 0) player.chargeAim = moveAngle;
    player.charge = Math.min(1, player.charge + dt / 0.55);
  }
  if (ballDistance > 88) player.charge = Math.max(0, player.charge - dt * 0.5);
  let playerFire = null;
  if (player.charge >= 1 && canShoot) {
    playerFire = { aimAngle: player.chargeAim ?? null, powerScale: 1.15, throughBlock: true };
    player.charge = 0;
  } else if (input.shoot && canShoot) {
    playerFire = { aimAngle: moveAngle, powerScale: 1 };
  } else if (input.shootReleased && player.charge > 0.05 && ballDistance < 70 && player.shootCooldown <= 0) {
    playerFire = {
      aimAngle: player.chargeAim ?? null,
      powerScale: 0.55 + 0.6 * player.charge,
      throughBlock: player.charge >= 0.75,
    };
    player.charge = 0;
  }

  // 射门:同一帧只许一个人出脚,离球近的先——修掉双方同帧射门互相覆盖。
  const playerWantsShoot = playerFire !== null;
  const aiWantsShoot = aiMove.shoot && aiBallDistance < SHOOT.range && match.ai.shootCooldown <= 0;
  let shooter = null;
  if (playerWantsShoot && aiWantsShoot) shooter = ballDistance <= aiBallDistance ? 'you' : 'cpu';
  else if (playerWantsShoot) shooter = 'you';
  else if (aiWantsShoot) shooter = 'cpu';

  if (shooter === 'you') {
    fireShot(match, match.player, match.ai, goalMouth(true), SHOOT.power, SHOOT.spreadRadians, 0, random, playerFire);
  } else if (shooter === 'cpu') {
    const power = AI.shootPower * (brain.shootPowerScale ?? 1);
    fireShot(match, match.ai, match.player, goalMouth(false), power, 0.03, brain.shootError ?? 0, random);
  }

  collidePlayerBall(match.player, match.ball);
  collidePlayerBall(match.ai, match.ball);

  // 门将扑救要在球过线之前判,顺手把扑救记到扑出的那一方。
  const savedByYou = keeperSave(match.keeperYou, match.ball, random);
  const savedByCpu = savedByYou ? false : keeperSave(match.keeperCpu, match.ball, random);
  if (savedByYou) {
    match.stats.savesYou += 1;
    match.events.push({ type: 'save' });
  } else if (savedByCpu) {
    match.stats.savesCpu += 1;
    match.events.push({ type: 'save' });
  }

  const scorer = stepBall(match, dt);
  if (scorer) onGoal(match, scorer);

  // 球的拖影,渲染用。
  match.ball.trail.push({ x: match.ball.x, y: match.ball.y });
  if (match.ball.trail.length > 8) match.ball.trail.shift();

  return match.events;
}

export function matchResult(match) {
  if (match.score.you > match.score.cpu) return 'win';
  if (match.score.you < match.score.cpu) return 'lose';
  return 'draw';
}

export function formatClock(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}
