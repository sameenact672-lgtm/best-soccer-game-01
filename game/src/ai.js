// AI 对手:每 thinkSeconds 秒做一次决定,带反应延迟,速度略慢于玩家。
// 不呆也不强:会追球、带球、瞄准射门,也会射失、也会被过掉。
import { AI, PITCH } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function normalize(x, y) {
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

export function createAi() {
  return {
    thinkTimer: 0,
    reactionTimer: 0,
    target: { x: PITCH.x + PITCH.width / 2, y: PITCH.y + PITCH.height / 2 },
    hadBall: false,
    tackleCooldown: 0,
    shootError: 0,
    shootPowerScale: 1,
    pressing: false,
    calm: false,
    misreadTimer: 0,
    misreadGap: 5,
    misreadDx: 0,
    misreadDy: 0,
  };
}

// 决定 AI 本帧的移动方向与是否射门。返回 { x, y, shoot }。
// state:物理模块的整场比赛状态;random:供射门误差用的随机函数。
export function decideAi(ai, state, dt, random) {
  const me = state.ai;
  const ball = state.ball;
  const player = state.player;
  const myGoal = { x: PITCH.x + PITCH.width, y: PITCH.y + PITCH.height / 2 };
  const theirGoal = { x: PITCH.x, y: PITCH.y + PITCH.height / 2 };

  const myDistance = distance(me.x, me.y, ball.x, ball.y);
  const playerDistance = distance(player.x, player.y, ball.x, ball.y);
  const iHaveBall = myDistance < 32;
  const playerHasBall = playerDistance < 32;

  // 最后 30 秒的情绪:落后就压上,领先就收着踢。
  ai.pressing = state.clock < 30 && state.score.cpu < state.score.you;
  ai.calm = state.clock < 30 && state.score.cpu > state.score.you;

  // 玩家刚拿到球时 AI 愣一下(反应延迟),只追球上一刻的位置。
  if (playerHasBall && !ai.hadBall) ai.reactionTimer = AI.reactionSeconds;
  ai.hadBall = playerHasBall;
  if (ai.reactionTimer > 0) ai.reactionTimer -= dt;

  ai.thinkTimer -= dt;
  if (ai.thinkTimer <= 0) {
    ai.thinkTimer = AI.thinkSeconds;
    if (iHaveBall) {
      // 带球向玩家球门推进,贴边线时往中路收,贴得越近收得越狠。
      const goalDirection = normalize(theirGoal.x - ball.x, theirGoal.y - ball.y);
      const pushInside = clamp((PITCH.y + PITCH.height / 2 - ball.y) * 0.004, -0.75, 0.75);
      ai.target = { x: ball.x + goalDirection.x * 60, y: ball.y + goalDirection.y * 60 + pushInside * 60 };
      // 有人堵在带球线路上就提前横向绕开,别一头撞上去把球送掉。
      if (playerDistance < 82) {
        const away = normalize(ball.x - player.x, ball.y - player.y);
        let perp = { x: -away.y, y: away.x };
        const centerY = PITCH.y + PITCH.height / 2;
        if (Math.abs(ball.y + perp.y * 84 - centerY) > Math.abs(ball.y - perp.y * 84 - centerY)) {
          perp = { x: -perp.x, y: -perp.y };
        }
        ai.target = { x: ball.x + perp.x * 84 + goalDirection.x * 46, y: ball.y + perp.y * 84 + goalDirection.y * 46 };
        ai.dodgeSprint = true;
      } else {
        ai.dodgeSprint = false;
      }
    } else if (playerHasBall) {
      // 压迫持球队员:贴到他与球门之间的射门线路上,近到能下脚抢断。
      const lane = normalize(myGoal.x - ball.x, myGoal.y - ball.y);
      const between = { x: ball.x + lane.x * 52, y: ball.y + lane.y * 52 };
      // 抢断冷却好了又贴得够近,就直冲球下脚,不然对方原地不动也能把球捂死。
      const goTackle = ai.tackleCooldown <= 0 && distance(me.x, me.y, ball.x, ball.y) < 82;
      ai.target = ai.reactionTimer > 0
        ? { x: ball.x - ball.vx * 0.3, y: ball.y - ball.vy * 0.3 }
        : goTackle ? { x: ball.x, y: ball.y } : between;
    } else {
      const ballSpeed = Math.hypot(ball.vx, ball.vy);
      const rightLine = PITCH.x + PITCH.width;
      const centerY = PITCH.y + PITCH.height / 2;
      if (ball.x > rightLine - 110 && Math.abs(ball.y - centerY) < 175) {
        // 自家门口的险情:只守门前,不碰球——追球只会把球往自家门里顶(实测乌龙来源)。
        // 就站门前一步跟住球的高度,剩下的交给门将;角旗附近的死球不在此列,照常去拿。
        ai.target = { x: rightLine - 58, y: clamp(ball.y, centerY - 55, centerY + 55) };
        if (ballSpeed < 25) {
          // 死球才处理:先绕到球的门侧,再进去轻轻清走。
          ai.target = { x: Math.min(ball.x + 30, rightLine - 20), y: ball.y };
          if (me.x > ball.x + 4 && myDistance < 60) {
            ai.target = { x: ball.x, y: ball.y };
          }
        }
      } else {
        // 自由球:绕到球的远门一侧再迎上去,不然只会把球往墙角里顶。
        const goalDir = normalize(theirGoal.x - ball.x, theirGoal.y - ball.y);
        ai.target = {
          x: clamp(ball.x + ball.vx * 0.22 - goalDir.x * 34, PITCH.x + 24, rightLine - 24),
          y: ball.y + ball.vy * 0.22 - goalDir.y * 34,
        };
        // 站位点在球的另一侧、我还没绕过去:先从侧面兜过去,别直穿球把球顶走。
        // 只限自家半场深处——那里的顶球会变成乌龙;进攻区域照旧糙着抢,别抢得太干净。
        if (ball.x > PITCH.x + PITCH.width / 2 + 100 && ai.target.x > ball.x + 4 && me.x < ball.x - 6) {
          ai.target = { x: ball.x + 10, y: ball.y + (me.y <= ball.y ? -78 : 78) };
        }
        // 球基本静止而我已经贴近:别在站位点上干等,直接走进去拿球。
        if (myDistance < 58 && ballSpeed < 40) {
          ai.target = { x: ball.x, y: ball.y };
        }
      }
    }
  }

    // 偶尔判断失误:站位偏掉一截,是看得见的"人味",不是数值上的手下留情。
    // 自家门前走廊里不犯这个错,那里的失误就是乌龙。
    const inCorridor = ball.x > PITCH.x + PITCH.width - 110
      && Math.abs(ball.y - (PITCH.y + PITCH.height / 2)) < 175;
    if (!inCorridor) {
      if (ai.misreadTimer > 0) {
        ai.misreadTimer -= dt;
      } else {
        ai.misreadGap -= dt;
        if (ai.misreadGap <= 0) {
          ai.misreadTimer = 0.7;
          ai.misreadGap = 7 + random() * 6;
          ai.misreadDx = (random() - 0.5) * 60;
          ai.misreadDy = (random() < 0.5 ? -1 : 1) * (45 + random() * 25);
        }
      }
    }
    const effTarget = ai.misreadTimer > 0 && !inCorridor
      ? { x: ai.target.x + ai.misreadDx, y: ai.target.y + ai.misreadDy }
      : ai.target;

  const toTarget = normalize(effTarget.x - me.x, effTarget.y - me.y);
  const speedScale = ai.reactionTimer > 0 && playerHasBall ? 0.6 : 1;
  const move = { x: toTarget.x * speedScale, y: toTarget.y * speedScale };

  // 冲刺追防:玩家带球而我离站位还远,就冲过去;抢自由球时明显落后也冲。
  const targetDistance = distance(me.x, me.y, effTarget.x, effTarget.y);
  let sprint = ai.dodgeSprint === true;
  if (playerHasBall && targetDistance > 80) sprint = true;
  if (!iHaveBall && !playerHasBall && myDistance > 120 && myDistance > playerDistance) sprint = true;

  // 射门判断:没人逼就带近了再打,被逼抢才在射程内抢射,偶尔打偏。
  let shoot = false;
  if (iHaveBall) {
    const goalDistance = distance(ball.x, ball.y, theirGoal.x, theirGoal.y);
    // 压上时更早起脚:离门远一点也打,赌一把。
    const inCloseRange = goalDistance < (ai.pressing ? 205 : 175);
    const pressed = playerDistance < 42;
    if (inCloseRange || (pressed && goalDistance < (ai.pressing ? 235 : 200))) {
      shoot = true;
      if (random() < AI.errorChance) {
        // 失误:瞄偏或提前起脚,球速也打折。
        ai.shootError = (random() - 0.5) * 2 * AI.maxErrorRadians;
        ai.shootPowerScale = 0.7;
      } else {
        ai.shootError = 0;
        ai.shootPowerScale = 1;
      }
    }
  }
  return { ...move, shoot, sprint };
}
