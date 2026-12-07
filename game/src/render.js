// 画布渲染:球场、球门、球员、球、记分牌、标题、进球横幅、终场结算。
// 只读比赛状态,不改任何逻辑;人群用固定种子生成,截图稳定。
// 第 5 轮是本会话全量重写:画面与第 4 轮一致,加两处——蓄力时玩家身前画一支
// 短虚线瞄准箭(顺着当前移动方向),蓄力越满箭越长,射门方向看得见,盲打变少;
// 开球提示("你开球"/"电脑开球")改成黄色:以前是白色大字,正盖在中圈球的位置上,
// 按像素找球的打法会把它当成球追,开球就丢球权(种子 41 复盘:开球 2.9 秒即丢球)。
import { BALL, HUD_HEIGHT, KEEPER, PITCH, PLAYER, VIEW, mulberry32 } from './config.js';
import { formatClock, matchResult } from './physics.js';

const COLORS = {
  hud: '#101828',
  pitchA: '#2f9e44',
  pitchB: '#2b8a3e',
  line: 'rgba(255,255,255,0.9)',
  you: '#2563eb',
  youDark: '#1d4ed8',
  cpu: '#dc2626',
  cpuDark: '#b91c1c',
  keeperYou: '#f59e0b',
  keeperYouDark: '#b45309',
  keeperCpu: '#7c3aed',
  keeperCpuDark: '#5b21b6',
  ball: '#f8f9fa',
  text: '#ffffff',
  muted: '#cbd5e1',
  accent: '#facc15',
};

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function makeCrowd(seed) {
  const random = mulberry32(seed);
  const dots = [];
  const palette = ['#f8f9fa', '#ffd43b', '#ff8787', '#74c0fc', '#63e6be', '#ffa94d', '#e599f7'];
  // 观众坐在球场四周的边带上。
  const bands = [
    { x0: 0, y0: PITCH.y - 14, x1: VIEW.width, y1: PITCH.y - 2 },
    { x0: 0, y0: PITCH.y + PITCH.height + 2, x1: VIEW.width, y1: PITCH.y + PITCH.height + 14 },
    { x0: 0, y0: PITCH.y, x1: PITCH.x - 6, y1: PITCH.y + PITCH.height },
    { x0: PITCH.x + PITCH.width + 6, y0: PITCH.y, x1: VIEW.width, y1: PITCH.y + PITCH.height },
  ];
  for (const band of bands) {
    const cols = Math.floor((band.x1 - band.x0) / 11);
    const rows = Math.floor((band.y1 - band.y0) / 10);
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < rows; r += 1) {
        if (random() < 0.25) continue;
        dots.push({
          x: band.x0 + c * 11 + 5 + random() * 3,
          y: band.y0 + r * 10 + 5 + random() * 3,
          color: palette[Math.floor(random() * palette.length)],
          phase: random() * Math.PI * 2,
        });
      }
    }
  }
  return dots;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const crowd = makeCrowd(20261207);
  let cheerTime = 0;

  function drawCrowd(now) {
    const jumping = cheerTime > now - 1.6;
    for (const dot of crowd) {
      const lift = jumping ? Math.abs(Math.sin(now * 9 + dot.phase)) * 4 : 0;
      ctx.fillStyle = dot.color;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y - lift, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPitch() {
    ctx.fillStyle = '#14532d';
    ctx.fillRect(0, HUD_HEIGHT, VIEW.width, VIEW.height - HUD_HEIGHT);
    // 草皮横纹。
    const stripeHeight = PITCH.height / 10;
    for (let i = 0; i < 10; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? COLORS.pitchA : COLORS.pitchB;
      ctx.fillRect(PITCH.x, PITCH.y + i * stripeHeight, PITCH.width, stripeHeight);
    }
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = PITCH.lineWidth;
    ctx.strokeRect(PITCH.x, PITCH.y, PITCH.width, PITCH.height);
    // 中线与中圈。
    ctx.beginPath();
    ctx.moveTo(PITCH.x + PITCH.width / 2, PITCH.y);
    ctx.lineTo(PITCH.x + PITCH.width / 2, PITCH.y + PITCH.height);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(PITCH.x + PITCH.width / 2, PITCH.y + PITCH.height / 2, 72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = COLORS.line;
    ctx.beginPath();
    ctx.arc(PITCH.x + PITCH.width / 2, PITCH.y + PITCH.height / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    // 禁区。
    ctx.strokeRect(PITCH.x, PITCH.y + PITCH.height / 2 - 110, 110, 220);
    ctx.strokeRect(PITCH.x + PITCH.width - 110, PITCH.y + PITCH.height / 2 - 110, 110, 220);
    // 角旗弧。
    for (const [cx, cy, start] of [
      [PITCH.x, PITCH.y, 0],
      [PITCH.x + PITCH.width, PITCH.y, Math.PI / 2],
      [PITCH.x, PITCH.y + PITCH.height, -Math.PI / 2],
      [PITCH.x + PITCH.width, PITCH.y + PITCH.height, Math.PI],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 12, start, start + Math.PI / 2);
      ctx.stroke();
    }
  }

  function drawGoals() {
    const mouthTop = PITCH.y + (PITCH.height - PITCH.goalMouth) / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(PITCH.x - PITCH.goalDepth, mouthTop, PITCH.goalDepth, PITCH.goalMouth);
    ctx.fillRect(PITCH.x + PITCH.width, mouthTop, PITCH.goalDepth, PITCH.goalMouth);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(PITCH.x - PITCH.goalDepth, mouthTop, PITCH.goalDepth, PITCH.goalMouth);
    ctx.strokeRect(PITCH.x + PITCH.width, mouthTop, PITCH.goalDepth, PITCH.goalMouth);
    // 球网纹:横竖交织成网眼。
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    for (let y = mouthTop + 12; y < mouthTop + PITCH.goalMouth; y += 12) {
      ctx.beginPath();
      ctx.moveTo(PITCH.x - PITCH.goalDepth, y);
      ctx.lineTo(PITCH.x, y);
      ctx.moveTo(PITCH.x + PITCH.width, y);
      ctx.lineTo(PITCH.x + PITCH.width + PITCH.goalDepth, y);
      ctx.stroke();
    }
    for (let x = 8; x < PITCH.goalDepth; x += 8) {
      ctx.beginPath();
      ctx.moveTo(PITCH.x - PITCH.goalDepth + x, mouthTop);
      ctx.lineTo(PITCH.x - PITCH.goalDepth + x, mouthTop + PITCH.goalMouth);
      ctx.moveTo(PITCH.x + PITCH.width + x, mouthTop);
      ctx.lineTo(PITCH.x + PITCH.width + x, mouthTop + PITCH.goalMouth);
      ctx.stroke();
    }
  }

  // 实体落地阴影:先铺一层椭圆影子,球员和球看起来才踩在草地上。
  function drawShadow(x, y, radius) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(x, y + radius * 0.8, radius * 0.95, radius * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawShadows(match) {
    drawShadow(match.ball.x, match.ball.y, 11);
    drawShadow(match.keeperYou.x, match.keeperYou.y, 14);
    drawShadow(match.keeperCpu.x, match.keeperCpu.y, 14);
    drawShadow(match.player.x, match.player.y, 16);
    drawShadow(match.ai.x, match.ai.y, 16);
  }

  function drawKeeper(entity, mainColor, darkColor) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(entity.x, entity.y + KEEPER.radius - 3, KEEPER.radius, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, KEEPER.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = darkColor;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, KEEPER.radius - 4, 0, Math.PI * 2);
    ctx.fill();
    // 手套:两侧两个白点。
    ctx.fillStyle = '#ffffff';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(entity.x + side * (KEEPER.radius + 2), entity.y + 2, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('门将', entity.x, entity.y + KEEPER.radius + 11);
  }

  function drawPlayer(entity, mainColor, darkColor, label, now = 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(entity.x, entity.y + PLAYER.radius - 3, PLAYER.radius, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 身体与号码方向。
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, PLAYER.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = darkColor;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, PLAYER.radius - 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(entity.team === 'you' ? '9' : '10', entity.x, entity.y);
    // 朝向小三角。
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.moveTo(entity.x + entity.facing * (PLAYER.radius + 7), entity.y);
    ctx.lineTo(entity.x + entity.facing * PLAYER.radius, entity.y - 5);
    ctx.lineTo(entity.x + entity.facing * PLAYER.radius, entity.y + 5);
    ctx.closePath();
    ctx.fill();
    // 体力条(只画给玩家):加宽加高带描边,力竭时红条闪烁并标「力竭」。
    if (entity.team === 'you') {
      const barWidth = 56;
      const barHeight = 8;
      const barX = entity.x - barWidth / 2;
      const barY = entity.y - PLAYER.radius - 19;
      const ratio = entity.stamina / 100;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      roundRect(ctx, barX, barY, barWidth, barHeight, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1;
      roundRect(ctx, barX, barY, barWidth, barHeight, 4);
      ctx.stroke();
      if (entity.staminaLocked) {
        ctx.fillStyle = Math.sin(now * 10) > 0 ? '#ef4444' : '#991b1b';
      } else if (ratio > 0.5) {
        ctx.fillStyle = '#4ade80';
      } else if (ratio > 0.25) {
        ctx.fillStyle = '#facc15';
      } else {
        ctx.fillStyle = '#f87171';
      }
      if (ratio > 0) {
        roundRect(ctx, barX, barY, Math.max(barWidth * ratio, 5), barHeight, 4);
        ctx.fill();
      }
      if (entity.staminaLocked) {
        ctx.fillStyle = '#fca5a5';
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.fillText('力竭', entity.x, barY - 8);
      }
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(label, entity.x, entity.y + PLAYER.radius + 12);
  }

  function drawBall(match) {
    const ball = match.ball;
    // 拖影:球速越快越明显。
    ball.trail.forEach((point, index) => {
      ctx.fillStyle = `rgba(255,255,255,${0.05 + (index / ball.trail.length) * 0.12})`;
      ctx.beginPath();
      ctx.arc(point.x, point.y, BALL.radius * (0.5 + (index / ball.trail.length) * 0.5), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(ball.x, ball.y + BALL.radius - 2, BALL.radius, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.ball;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, BALL.radius, 0, Math.PI * 2);
    ctx.fill();
    // 球纹:两个深色斑点。
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(ball.x - 2, ball.y - 1, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ball.x + 4.5, ball.y + 4, 2.4, 0, Math.PI * 2);
    ctx.fill();
    // 白边:亮色描边让球在绿茵上更跳。
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, BALL.radius - 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 蓄力瞄准箭:按住空格时,从玩家身前沿当前移动方向画一支短虚线箭,
  // 蓄力越满箭越长;站着不动就顺着朝向画。松开空格就朝箭的方向打。
  function drawAimArrow(match) {
    const player = match.player;
    if (player.charge <= 0.02) return;
    const speed = Math.hypot(player.vx, player.vy);
    let dirX = player.facing;
    let dirY = 0;
    if (speed > 40) {
      dirX = player.vx / speed;
      dirY = player.vy / speed;
    }
    const length = 34 + 34 * player.charge;
    const startX = player.x + dirX * (PLAYER.radius + 4);
    const startY = player.y + dirY * (PLAYER.radius + 4);
    const endX = player.x + dirX * (PLAYER.radius + 4 + length);
    const endY = player.y + dirY * (PLAYER.radius + 4 + length);
    ctx.save();
    ctx.strokeStyle = player.charge < 0.85 ? 'rgba(250,204,21,0.9)' : 'rgba(248,113,113,0.95)';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.setLineDash([]);
    const headAngle = Math.atan2(dirY, dirX);
    ctx.beginPath();
    ctx.moveTo(endX + Math.cos(headAngle) * 10, endY + Math.sin(headAngle) * 10);
    ctx.lineTo(endX + Math.cos(headAngle + 2.5) * 10, endY + Math.sin(headAngle + 2.5) * 10);
    ctx.lineTo(endX + Math.cos(headAngle - 2.5) * 10, endY + Math.sin(headAngle - 2.5) * 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawScoreboard(match) {
    ctx.fillStyle = COLORS.hud;
    ctx.fillRect(0, 0, VIEW.width, HUD_HEIGHT);
    ctx.fillStyle = COLORS.text;
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('你', 330, HUD_HEIGHT / 2);
    ctx.fillStyle = COLORS.accent;
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(`${match.score.you}  :  ${match.score.cpu}`, VIEW.width / 2, HUD_HEIGHT / 2);
    ctx.fillStyle = COLORS.text;
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('电脑', 630, HUD_HEIGHT / 2);
    ctx.fillStyle = COLORS.accent;
    ctx.font = 'bold 24px system-ui, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(formatClock(match.clock), VIEW.width - 24, HUD_HEIGHT / 2);
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.muted;
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('小小足球 1v1 · 90 秒', 24, HUD_HEIGHT / 2);
  }

  function drawCenterPanel(lines, accentLine, yOverride) {
    const panelWidth = 560;
    const panelHeight = 96 + lines.length * 34;
    const x = (VIEW.width - panelWidth) / 2;
    const y = yOverride ?? (VIEW.height - panelHeight) / 2;
    ctx.fillStyle = 'rgba(16,24,40,0.88)';
    roundRect(ctx, x, y, panelWidth, panelHeight, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, panelWidth, panelHeight, 16);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (accentLine) {
      ctx.fillStyle = COLORS.accent;
      ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.fillText(accentLine, VIEW.width / 2, y + 52);
    }
    lines.forEach((line, index) => {
      ctx.fillStyle = line.dim ? COLORS.muted : COLORS.text;
      ctx.font = line.big ? 'bold 22px system-ui, sans-serif' : '17px system-ui, sans-serif';
      ctx.fillText(line.text, VIEW.width / 2, y + (accentLine ? 104 : 52) + index * 34);
    });
  }

  function drawTitle(match) {
    drawScoreboard(match);
    drawPitch();
    drawGoals();
    drawCrowd(0);
    // 封面就摆出开球站位:双方球员、门将和球都露出来,面板挪到上方别挡人。
    drawShadows(match);
    drawBall(match);
    drawKeeper(match.keeperYou, COLORS.keeperYou, COLORS.keeperYouDark);
    drawKeeper(match.keeperCpu, COLORS.keeperCpu, COLORS.keeperCpuDark);
    drawPlayer(match.player, COLORS.you, COLORS.youDark, '你', 0);
    drawPlayer(match.ai, COLORS.cpu, COLORS.cpuDark, '电脑', 0);
    drawCenterPanel([
      { text: '90 秒 1v1 · 进球多者胜', big: true },
      { text: '方向键带球 · 按住空格蓄力,松开朝方向键射门', big: true },
      { text: '按 Enter 或点击画面开球', dim: true },
    ], '小小足球 1v1', HUD_HEIGHT + 24);
  }

  function drawGoalBanner(match) {
    // 横幅加底板并整体上移,别糊在球员脸上。
    const plateWidth = 540;
    const plateHeight = 196;
    const plateX = (VIEW.width - plateWidth) / 2;
    const plateY = VIEW.height / 2 - 168;
    ctx.fillStyle = 'rgba(16,24,40,0.86)';
    roundRect(ctx, plateX, plateY, plateWidth, plateHeight, 18);
    ctx.fill();
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 2;
    roundRect(ctx, plateX, plateY, plateWidth, plateHeight, 18);
    ctx.stroke();
    ctx.fillStyle = COLORS.accent;
    // GOAL! 弹入:头 0.25 秒从小弹到大,带一点过冲,进球要"砸"进眼睛里。
    const popT = Math.max(0, Math.min(1, (2.2 - match.freezeTimer) / 0.25));
    const popScale = 0.55 + 0.45 * (1 - Math.pow(1 - popT, 3)) + (popT < 1 ? Math.sin(popT * Math.PI) * 0.08 : 0);
    ctx.font = `bold ${Math.round(64 * popScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GOAL!', VIEW.width / 2, plateY + 58);
    ctx.fillStyle = COLORS.text;
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(match.goalMessage, VIEW.width / 2, plateY + 122);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(`比分 ${match.score.you} : ${match.score.cpu}`, VIEW.width / 2, plateY + 158);
  }

  function drawFullTime(match) {
    const result = matchResult(match);
    const headline = result === 'win' ? '你赢啦!' : result === 'lose' ? '惜败,再来一局!' : '平局,难分高下!';
    const detail = result === 'win'
      ? '终场哨响,你带走了胜利'
      : result === 'lose' ? '终场哨响,电脑队笑到了最后' : '终场哨响,双方握手言和';
    const stats = match.stats || { shotsYou: 0, shotsCpu: 0, savesYou: 0, savesCpu: 0 };
    const lines = [
      { text: `最终比分  ${match.score.you}  :  ${match.score.cpu}`, big: true },
      { text: detail },
      { text: `射门  你 ${stats.shotsYou} · 电脑 ${stats.shotsCpu}    扑救  你 ${stats.savesYou} · 电脑 ${stats.savesCpu}` },
    ];
    if (match.records) {
      lines.push({ text: `连胜 ${match.records.streak} 场 · 最佳净胜球 ${match.records.best}` });
    }
    lines.push({ text: '按 R 或点击画面重开', dim: true });
    drawCenterPanel(lines, headline);
  }

  return {
    render(match, now) {
      ctx.clearRect(0, 0, VIEW.width, VIEW.height);
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
      if (match.state === 'title') {
        drawTitle(match);
        return;
      }
      // 进球头 0.4 秒轻微震屏,幅度随冻结剩余时间衰减。
      const shaking = match.state === 'goal' && match.freezeTimer > 1.8;
      if (shaking) {
        const k = (match.freezeTimer - 1.8) / 0.4;
        ctx.save();
        ctx.translate((Math.random() - 0.5) * 9 * k, (Math.random() - 0.5) * 7 * k);
      }
      drawScoreboard(match);
      drawPitch();
      drawGoals();
      drawCrowd(now);
      drawShadows(match);
      drawBall(match);
      // 蓄力条:按住空格时在玩家头顶涨满,颜色由绿转红。
      if (match.player.charge > 0.02) {
        const c = match.player.charge;
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(match.player.x - 22, match.player.y - 32, 44, 6);
        ctx.fillStyle = c < 0.5 ? '#4ade80' : c < 0.85 ? '#facc15' : '#f87171';
        ctx.fillRect(match.player.x - 22, match.player.y - 32, 44 * c, 6);
      }
      drawAimArrow(match);
      drawKeeper(match.keeperYou, COLORS.keeperYou, COLORS.keeperYouDark);
      drawKeeper(match.keeperCpu, COLORS.keeperCpu, COLORS.keeperCpuDark);
      drawPlayer(match.player, COLORS.you, COLORS.youDark, '你', now);
      drawPlayer(match.ai, COLORS.cpu, COLORS.cpuDark, '电脑', now);
      if (match.state === 'kickoff') {
        ctx.fillStyle = 'rgba(16,24,40,0.55)';
        ctx.fillRect(0, HUD_HEIGHT, VIEW.width, VIEW.height - HUD_HEIGHT);
        // 开球提示用黄色,不用白色:白字正盖在中圈球上,按像素找球会被它带偏。
        ctx.fillStyle = COLORS.accent;
        ctx.font = 'bold 34px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(match.kickoffTeam === 'you' ? '你开球' : '电脑开球', VIEW.width / 2, VIEW.height / 2);
      }
      if (match.state === 'goal') {
        cheerTime = now;
        drawGoalBanner(match);
      }
      if (match.state === 'fulltime') {
        drawFullTime(match);
      }
      if (shaking) ctx.restore();
    },
  };
}
