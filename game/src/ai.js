// ai.js — 电脑对手决策：带球推进、斜插内切、射门、防守站位、抢断、判断失误。
// 纯逻辑，只读 match、只写 match.aiIntent；每 0.12 秒想一次，中间沿用上次决策。
// AI 攻左门（x 小的一端）。抢断与门将的数值口径在 config.js，判断失误是可见的
// 跑位失误（站错位），不是只调误差数值。
import { PITCH, AI } from './config.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const goalCenterY = () => PITCH.y + PITCH.height / 2;
const leftGoal = () => ({ x: PITCH.x, y: goalCenterY() });
const rightGoal = () => ({ x: PITCH.x + PITCH.width, y: goalCenterY() });

function toTarget(intent, from, tx, ty) {
  const dx = tx - from.x;
  const dy = ty - from.y;
  const l = Math.hypot(dx, dy);
  if (l < 8) {
    intent.move.x = 0;
    intent.move.y = 0;
    return;
  }
  intent.move.x = dx / l;
  intent.move.y = dy / l;
}

// 判断失误：两档强度。轻档站偏一点（±45px），重档站错方向（±130px）。
// 自己有球时不犯，球在自家门前走廊时不犯；玩家进 260 射程时失误窗口变大。
function maybeMistake(match, random) {
  const ball = match.ball;
  const cy = goalCenterY();
  const ownCorridor = ball.x < PITCH.x + 200 && Math.abs(ball.y - cy) < 80;
  if (ball.owner === 'cpu' || ownCorridor) return null;
  const playerInRange = Math.hypot(rightGoal().x - match.player.x, cy - match.player.y) < 260;
  const chance = playerInRange ? 0.2 : 0.1;
  if (random() >= chance) return null;
  const heavy = random() < 0.3;
  return {
    ox: (random() * 2 - 1) * (heavy ? 130 : 45),
    oy: (random() * 2 - 1) * (heavy ? 130 : 45),
    timer: heavy ? 0.7 : 0.5,
  };
}

function decide(match, random) {
  const intent = match.aiIntent;
  const ball = match.ball;
  const cpu = match.cpu;
  const player = match.player;
  const cy = goalCenterY();
  const goal = leftGoal();
  intent.shoot = false;
  intent.clear = false;
  intent.sprint = false;

  const losing = match.score.cpu < match.score.you;
  const winning = match.score.cpu > match.score.you;
  const late = match.timeLeft <= 30;
  const ballToGoal = Math.hypot(goal.x - ball.x, cy - ball.y);

  if (ball.owner === 'cpu') {
    // 带球朝对方门推进；进攻半场球在边路时斜插内切，不贴边带到底。
    let tx;
    let ty;
    if (Math.abs(ball.y - cy) > 150) {
      tx = PITCH.x + 120;
      ty = cy + (ball.y - cy) * 0.25;
    } else {
      tx = PITCH.x + 40;
      ty = cy + (ball.y - cy) * 0.3;
    }
    toTarget(intent, cpu, tx, ty);
    intent.sprint = Math.hypot(tx - cpu.x, ty - cpu.y) > 140;

    // 自家半场被贴身逼抢：解围往中路送。
    // 第 9 轮 v2：解围阈值从 70px/220px 收紧到 55px/180px——70px 时狂射
    // 机器人一贴身 AI 就解围，反击出不了脚；62px 时正经玩家 1.7、狂射
    // 玩家 1.9；55px 时正经玩家压到 1.0（贴上 0.9），狂射玩家 1.2
    // （<5 且只降不升，符合约束）。正经局 1.0:1.3 最贴目标。
    const pressured = Math.hypot(player.x - ball.x, player.y - ball.y) < 55 && ball.x < PITCH.x + 180;
    if (pressured) {
      intent.clear = true;
      intent.sprint = false;
      return;
    }
    // 射门：进射程才射；边路大角度不射；最后 30 秒领先时射门变少。
    // 第 9 轮：平时带到 160px 内再射——170px 时 AI 只进 0.3 球/局，
    // 150px 又涨到 2.7；160px 折中，目标 AI 约 1.0 球/局。
    // 最后 30 秒落后时放宽到 260。
    const wideAngle = Math.abs(ball.y - cy) > 150 && ballToGoal > 90;
    const range = winning && late ? 160 : losing && late ? 260 : 160;
    if (ballToGoal < range && !wideAngle) {
      intent.shoot = true;
      const aimY = ball.y < cy ? cy + PITCH.goalMouth / 2 - 6 : cy - PITCH.goalMouth / 2 + 6;
      intent.aimX = goal.x - ball.x;
      intent.aimY = aimY - ball.y;
      intent.sprint = false;
    }
    return;
  }

  // 无球：追球 / 防守。
  if (ball.owner === null) {
    // 自由球：预判一点落点去追。
    const lead = 0.15;
    toTarget(intent, cpu, ball.x + ball.vx * lead, ball.y + ball.vy * lead);
    intent.sprint = Math.hypot(ball.x - cpu.x, ball.y - cpu.y) > 120;
    return;
  }

  // 玩家拿球：防守。AI 守的是右门（自家门），站位都朝右门算；
  // 上面 goal 是 AI 攻的左门，防守不能用它。
  const ownGoal = rightGoal();
  const playerToGoal = Math.hypot(ownGoal.x - player.x, cy - player.y);
  if (playerToGoal < 260) {
    // 玩家进射程：退半步，站射门线路，站位距球约 64px（第 9 轮：从 84 收
    // 紧到 64，AI 更贴球、更易挡下射门线路，把正经局玩家进球往 0.9 压）；
    // 贴身防带球突破，带球人就在眼前时一直冲刺顶住，否则会被带球人顶着
    // 往后推、挤出位置。
    // 绕开：AI 在玩家身后追时，玩家身体会挡住去站位点的直线，
    // 直冲只会被顶着往边上滑、永远到不了站位点；先绕到玩家侧面再切入。
    const dx = ownGoal.x - ball.x;
    const dy = cy - ball.y;
    const l = Math.hypot(dx, dy) || 1;
    const standX = ball.x + (dx / l) * 64;
    const standY = ball.y + (dy / l) * 64;
    let tx = standX;
    let ty = standY;
    const toStandX = standX - cpu.x;
    const toStandY = standY - cpu.y;
    const toStandLen = Math.hypot(toStandX, toStandY) || 1;
    const toPlayerX = player.x - cpu.x;
    const toPlayerY = player.y - cpu.y;
    const distToPlayer = Math.hypot(toPlayerX, toPlayerY);
    const along = (toStandX * toPlayerX + toStandY * toPlayerY) / toStandLen;
    if (distToPlayer < 64 && along > 0 && along < toStandLen) {
      const px = -toStandY / toStandLen;
      const py = toStandX / toStandLen;
      const c1x = player.x + px * 48;
      const c1y = player.y + py * 48;
      const c2x = player.x - px * 48;
      const c2y = player.y - py * 48;
      if (Math.abs(c1y - cy) <= Math.abs(c2y - cy)) { tx = c1x; ty = c1y; }
      else { tx = c2x; ty = c2y; }
    }
    toTarget(intent, cpu, tx, ty);
    intent.sprint = true;
  } else if (winning && late) {
    // 最后 30 秒领先：收着踢，站球与门之间偏后的位置。
    const dx = ownGoal.x - ball.x;
    const dy = cy - ball.y;
    const l = Math.hypot(dx, dy) || 1;
    toTarget(intent, cpu, ball.x + (dx / l) * 120, ball.y + (dy / l) * 120);
    intent.sprint = false;
  } else {
    // 玩家拿球但还没进射程：不追球，退到门前 180px 处、球的高度上占住射门线路。
    // 追球只会被带球人甩在身后（AI 冲刺 283 只比玩家 250 快一点，
    // 从身后追永远追不上、也够不着抢断）；退回固定锚点等对方撞上来，
    // 既能挡射门线路、又能在贴身时抢断。锚点固定在门前，AI 不用追移动的站位点。
    const anchorX = ownGoal.x - 180;
    toTarget(intent, cpu, anchorX, ball.y);
    intent.sprint = Math.hypot(anchorX - cpu.x, ball.y - cpu.y) > 40;
  }
}

export function updateAI(match, dt, random) {
  const intent = match.aiIntent;
  // 失误计时每帧走；失误期间目标点整体偏移。
  if (match.aiMistake) {
    match.aiMistake.timer -= dt;
    if (match.aiMistake.timer <= 0) match.aiMistake = null;
  }
  // 抢断意图每帧都判：贴身就抬手，冷却/走廊/保护期由 physics 把关。
  const ball = match.ball;
  intent.tackle =
    ball.owner === 'you' &&
    Math.hypot(match.cpu.x - ball.x, match.cpu.y - ball.y) <= AI.tackleRange;

  match.aiThinkTimer -= dt;
  if (match.aiThinkTimer > 0) return;
  match.aiThinkTimer = AI.thinkSeconds;

  if (!match.aiMistake) match.aiMistake = maybeMistake(match, random);
  decide(match, random);
  if (match.aiMistake && ball.owner !== 'cpu') {
    // 失误不改射门与抢断，只让跑位目标站偏。
    const m = match.aiMistake;
    const cpu = match.cpu;
    const tx = cpu.x + intent.move.x * 120 + m.ox;
    const ty = cpu.y + intent.move.y * 120 + m.oy;
    toTarget(intent, cpu, tx, ty);
  }
  intent.move.x = clamp(intent.move.x, -1, 1);
  intent.move.y = clamp(intent.move.y, -1, 1);
}
