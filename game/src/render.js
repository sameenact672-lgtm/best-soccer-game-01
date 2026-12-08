// render.js — 画布渲染：球场、球门球网、球员、球、记分牌、时钟、
// 蓄力条与瞄准箭、进球横幅、开球面板、终场数据屏。只画画，不碰逻辑。
// 颜色口径：玩家蓝 #2563EB、AI 红 #DC2626（像素驱动靠色识别，别改），
// 门将绿，球白，大标题用黄字（不干扰找球的白色聚类）。
import { VIEW, HUD_HEIGHT, PITCH, PLAYER, AI, KEEPER, BALL } from './config.js';
import { STATES } from './physics.js';

const BLUE = '#2563eb';
const BLUE_DARK = '#1e40af';
const RED = '#dc2626';
const RED_DARK = '#991b1b';
const KEEPER_GREEN = '#22c55e';
const KEEPER_DARK = '#15803d';
const YELLOW = '#fde047';
const WHITE = '#ffffff';

const goalCenterY = () => PITCH.y + PITCH.height / 2;
const mouthTop = () => goalCenterY() - PITCH.goalMouth / 2;
const mouthBottom = () => goalCenterY() + PITCH.goalMouth / 2;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function drawPitch(ctx) {
  // 场外深绿，场内草纹竖条。
  ctx.fillStyle = '#14532d';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const stripeW = 114;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2f9e44' : '#2a8f3e';
    ctx.fillRect(PITCH.x + i * stripeW, PITCH.y, stripeW, PITCH.height);
  }
  ctx.fillStyle = '#2f9e44';
  ctx.fillRect(PITCH.x + 8 * stripeW, PITCH.y, PITCH.width - 8 * stripeW, PITCH.height);

  // 白线：边线、中线、中圈、禁区、球门区、角弧。
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = PITCH.lineWidth;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.width, PITCH.height);
  ctx.beginPath();
  ctx.moveTo(PITCH.x + PITCH.width / 2, PITCH.y);
  ctx.lineTo(PITCH.x + PITCH.width / 2, PITCH.y + PITCH.height);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH.x + PITCH.width / 2, goalCenterY(), 80, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(PITCH.x + PITCH.width / 2, goalCenterY(), 4, 0, Math.PI * 2);
  ctx.fill();
  for (const left of [true, false]) {
    const x0 = left ? PITCH.x : PITCH.x + PITCH.width - 120;
    ctx.strokeRect(x0, goalCenterY() - 150, 120, 300);
    const gx0 = left ? PITCH.x : PITCH.x + PITCH.width - 48;
    ctx.strokeRect(gx0, goalCenterY() - 90, 48, 180);
    ctx.beginPath();
    ctx.arc(left ? PITCH.x + 84 : PITCH.x + PITCH.width - 84, goalCenterY(), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [cx, cy, a0, a1] of [
    [PITCH.x, PITCH.y, 0, Math.PI / 2],
    [PITCH.x + PITCH.width, PITCH.y, Math.PI / 2, Math.PI],
    [PITCH.x, PITCH.y + PITCH.height, -Math.PI / 2, 0],
    [PITCH.x + PITCH.width, PITCH.y + PITCH.height, Math.PI, Math.PI * 1.5],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 12, a0, a1);
    ctx.stroke();
  }
  drawGoal(ctx, true);
  drawGoal(ctx, false);
}

// 球门：白门柱 + 球网交叉线纹。
function drawGoal(ctx, left) {
  const gx = left ? PITCH.x - PITCH.goalDepth : PITCH.x + PITCH.width;
  const gy = mouthTop();
  ctx.fillStyle = 'rgba(226,232,240,0.28)';
  ctx.fillRect(gx, gy, PITCH.goalDepth, PITCH.goalMouth);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = gy + (i * PITCH.goalMouth) / 4;
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + PITCH.goalDepth, y);
    ctx.stroke();
  }
  for (let i = 0; i <= 2; i++) {
    const x = gx + (i * PITCH.goalDepth) / 2;
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x, gy + PITCH.goalMouth);
    ctx.stroke();
  }
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(left ? PITCH.x : PITCH.x + PITCH.width, mouthTop());
  ctx.lineTo(left ? PITCH.x : PITCH.x + PITCH.width, mouthBottom());
  ctx.stroke();
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.arc(left ? PITCH.x : PITCH.x + PITCH.width, mouthTop(), 4, 0, Math.PI * 2);
  ctx.arc(left ? PITCH.x : PITCH.x + PITCH.width, mouthBottom(), 4, 0, Math.PI * 2);
  ctx.fill();
}

function drawShadow(ctx, x, y, r) {
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.85, r * 0.95, r * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPerson(ctx, x, y, r, fill, dark, facingX, facingY, diving) {
  drawShadow(ctx, x, y, r);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = dark;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, r - 3, 0, Math.PI * 2);
  ctx.stroke();
  // 朝向小 tick。
  ctx.strokeStyle = dark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + facingX * (r + 4), y + facingY * (r + 4));
  ctx.stroke();
  if (diving) {
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawBall(ctx, x, y) {
  drawShadow(ctx, x, y, BALL.radius);
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.arc(x, y, BALL.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // 深色斑点（小，不盖住白色主体）。
  ctx.fillStyle = '#1f2937';
  for (const [ox, oy] of [[-4, -3], [4, 2], [0, 6]]) {
    ctx.beginPath();
    ctx.arc(x + ox, y + oy, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBar(ctx, x, y, w, h, frac, fill) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  rr(ctx, x - 1, y - 1, w + 2, h + 2, 3);
  ctx.fill();
  ctx.fillStyle = fill;
  if (frac > 0) {
    rr(ctx, x, y, Math.max(2, w * frac), h, 2);
    ctx.fill();
  }
}

function drawCharge(ctx, match) {
  const p = match.player;
  const ball = match.ball;
  // 蓄力条在玩家头顶，体力条上方。
  const frac = Math.min(1, match.chargeTime / 0.5);
  drawBar(ctx, p.x - 28, p.y - 46, 56, 7, frac, frac >= 0.75 ? '#f97316' : YELLOW);
  // 瞄准箭头：从球指向蓄力开始时锁定的方向（没锁就指远角）。
  let dx;
  let dy;
  if (match.aimLock) {
    dx = match.aimLock.x;
    dy = match.aimLock.y;
  } else {
    const gx = PITCH.x + PITCH.width;
    const ty = ball.y < goalCenterY() ? mouthBottom() - 6 : mouthTop() + 6;
    dx = gx - ball.x;
    dy = ty - ball.y;
  }
  const l = Math.hypot(dx, dy) || 1;
  const ax = ball.x + (dx / l) * 48;
  const ay = ball.y + (dy / l) * 48;
  ctx.strokeStyle = YELLOW;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(ball.x + (dx / l) * 16, ball.y + (dy / l) * 16);
  ctx.lineTo(ax, ay);
  ctx.stroke();
  ctx.fillStyle = YELLOW;
  ctx.beginPath();
  ctx.arc(ax, ay, 4, 0, Math.PI * 2);
  ctx.fill();
}

function drawStamina(ctx, match) {
  const p = match.player;
  const frac = (p.stamina ?? 100) / 100;
  const fill = match.sprintLocked ? '#ef4444' : frac > 0.5 ? '#4ade80' : frac > 0.25 ? YELLOW : '#f97316';
  drawBar(ctx, p.x - 28, p.y - 34, 56, 8, frac, fill);
}

function drawHud(ctx, match) {
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, VIEW.width, HUD_HEIGHT);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(0, HUD_HEIGHT - 2, VIEW.width, 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillStyle = '#93c5fd';
  ctx.fillText(`你 ${match.score.you}`, 150, HUD_HEIGHT / 2 + 1);
  ctx.fillStyle = WHITE;
  ctx.fillText(formatClock(match.timeLeft), VIEW.width / 2, HUD_HEIGHT / 2 + 1);
  ctx.fillStyle = '#fca5a5';
  ctx.fillText(`${match.score.cpu} 电脑`, VIEW.width - 150, HUD_HEIGHT / 2 + 1);
}

function drawGoalBanner(ctx, match) {
  const text = match.goalScorer === 'you' ? 'GOAL! 你进球了' : 'GOAL! 电脑进球';
  ctx.save();
  ctx.fillStyle = 'rgba(2,6,23,0.72)';
  rr(ctx, VIEW.width / 2 - 230, 96, 460, 84, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(253,224,71,0.8)';
  ctx.lineWidth = 2;
  rr(ctx, VIEW.width / 2 - 230, 96, 460, 84, 14);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = YELLOW;
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillText(text, VIEW.width / 2, 138);
  ctx.restore();
}

function drawMenu(ctx) {
  ctx.fillStyle = 'rgba(2,6,23,0.82)';
  rr(ctx, 230, 84, 500, 216, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1.5;
  rr(ctx, 230, 84, 500, 216, 16);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = YELLOW;
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.fillText('小小足球 1v1', 480, 122);
  ctx.fillStyle = YELLOW;
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillText('90 秒进更多球赢', 480, 156);
  ctx.fillStyle = WHITE;
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('方向键 / WASD：带球跑　Shift：疾跑（耗体力）', 480, 190);
  ctx.fillText('空格：按住蓄力，松开朝锁定方向射门', 480, 216);
  ctx.fillText('护球变向更难被断　R：重开', 480, 242);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText('点击或按空格开始', 480, 278);
}

function drawKickoffHint(ctx) {
  ctx.textAlign = 'center';
  ctx.fillStyle = YELLOW;
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('开球！', VIEW.width / 2, 92);
}

function drawEndScreen(ctx, match) {
  ctx.fillStyle = 'rgba(2,6,23,0.78)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.fillStyle = 'rgba(2,6,23,0.88)';
  rr(ctx, 270, 130, 420, 320, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1.5;
  rr(ctx, 270, 130, 420, 320, 16);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = YELLOW;
  ctx.font = 'bold 36px system-ui, sans-serif';
  ctx.fillText('终场', 480, 172);
  ctx.fillStyle = WHITE;
  ctx.font = 'bold 56px system-ui, sans-serif';
  ctx.fillText(`${match.score.you} : ${match.score.cpu}`, 480, 232);
  const s = match.stats;
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(`射门　你 ${s.youShots} - ${s.cpuShots} 电脑`, 480, 288);
  ctx.fillText(`扑救　你 ${s.youSaves} - ${s.cpuSaves} 电脑`, 480, 320);
  const end = match.endStats || {};
  if (end.streak !== undefined) {
    ctx.fillStyle = YELLOW;
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText(
      `连胜 ${end.streak} 场 · 最佳净胜 ${end.bestDiff >= 0 ? '+' : ''}${end.bestDiff}`,
      480,
      356,
    );
  }
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText('按 R 或点击重开', 480, 414);
}

export function drawGame(ctx, match) {
  ctx.clearRect(0, 0, VIEW.width, VIEW.height);
  ctx.save();
  if (match.shake > 0.5) {
    const m = match.shake;
    ctx.translate(Math.sin(match.elapsed * 47) * m * 0.5, Math.cos(match.elapsed * 39) * m * 0.5);
  }
  drawPitch(ctx);
  const ky = match.keeperYou;
  const kc = match.keeperCpu;
  drawPerson(ctx, ky.x, ky.y, KEEPER.radius, KEEPER_GREEN, KEEPER_DARK, 1, 0, match.keeperYouDive > 0);
  drawPerson(ctx, kc.x, kc.y, KEEPER.radius, KEEPER_GREEN, KEEPER_DARK, -1, 0, match.keeperCpuDive > 0);
  const p = match.player;
  const cpu = match.cpu;
  drawPerson(ctx, p.x, p.y, PLAYER.radius, BLUE, BLUE_DARK, p.facingX, p.facingY, false);
  drawPerson(ctx, cpu.x, cpu.y, AI.radius, RED, RED_DARK, cpu.facingX, cpu.facingY, false);
  drawBall(ctx, match.ball.x, match.ball.y);
  if (match.state === STATES.PLAYING || match.state === STATES.KICKOFF) {
    drawStamina(ctx, match);
    if (match.charging) drawCharge(ctx, match);
  }
  ctx.restore();
  drawHud(ctx, match);
  if (match.state === STATES.MENU) drawMenu(ctx);
  if (match.state === STATES.KICKOFF) drawKickoffHint(ctx);
  if (match.state === STATES.GOAL) drawGoalBanner(ctx, match);
  if (match.state === STATES.FULL_TIME) drawEndScreen(ctx, match);
}
