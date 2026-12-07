// 全部数值常量集中在这里。单位:逻辑像素与秒。
// 第 5 轮调过的数:AI 抢断冷却 2.4→3.2 秒、成功率 0.40→0.32
// (种子 33 复盘:整场 9–11 次成功抢断把玩家控球切碎,这是零射门的主因之一);
// 门将双向调:玩家门将反应 0.18→0.15、速度 256→272、误差 18→14,
// 电脑门将反应 0.24→0.26、速度 212→204、误差 28→32——真人实测里 AI
// 场均进 5–8 个(好机器人只丢 2.5 个),弱防守下门将是最后一道防线,
// 玩家门将稳一点、电脑门将漏一点,正经局从 2.2:2.5 回到 2.5:2.5。
// 其余数值与第 4 轮一致:玩家射门 740/散布 0.045、AI 射门 495/误差 0.40。
export const VIEW = { width: 960, height: 640 };
export const HUD_HEIGHT = 44;

export const PITCH = {
  x: 24,
  y: 60,
  width: 912,
  height: 564,
  goalMouth: 110,
  goalDepth: 24,
  lineWidth: 3,
};

export const MATCH_SECONDS = 90;
export const GOAL_FREEZE_SECONDS = 2.2;
export const KICKOFF_FREEZE_SECONDS = 1.0;

export const PLAYER = {
  radius: 16,
  speed: 250,
  sprintMultiplier: 1.45,
  staminaMax: 100,
  staminaDrainPerSecond: 34,
  staminaRegenPerSecond: 30,
  staminaResumeAt: 20,
};

export const AI = {
  radius: 16,
  speed: 218,
  sprintMultiplier: 1.3,
  thinkSeconds: 0.12,
  reactionSeconds: 0.28,
  shootRange: 240,
  shootPower: 495,
  errorChance: 0.26,
  maxErrorRadians: 0.40,
  tackleRange: 40,
  tackleCooldownSeconds: 3.2,
  tackleSuccessChance: 0.32,
};

// 门将:门前横向跟球,来球快能扑,慢球直接没收再大脚开出去。
// 跟球带反应间隔与误差,不是激光制导;扑救有冷却,补射有机会。
// 第 4 轮:玩家门将反应 0.20→0.18、速度 248→256,
// 电脑门将反应 0.26→0.23、速度 208→218,两边都更稳一点。
// 第 5 轮:玩家门将再稳一点(0.15/272/误差 14),电脑门将松一点(0.26/204/误差 32)。
export const KEEPER = {
  radius: 14,
  speed: 272,
  speedCpu: 204,
  homeOffset: 30,
  stepOutDistance: 170,
  stepOutMax: 16,
  diveSpeed: 340,
  diveReach: 12,
  clearMinSpeed: 300,
  saveCooldownSeconds: 0.3,
  reactSeconds: 0.15,
  trackError: 14,
  reactSecondsCpu: 0.26,
  trackErrorCpu: 32,
};

export const BALL = {
  radius: 11,
  friction: 0.9,
  maxSpeed: 900,
  dribbleDistance: 30,
};

export const SHOOT = {
  power: 740,
  cooldownSeconds: 0.35,
  range: 48,
  spreadRadians: 0.045,
  // 距离衰减:离门越远力量掉得越多、散布越大。
  // 第 4 轮衰减更陡(560→480、下限 0.42→0.38):
  // 远射吃亏、近射基本不受影响,专打无脑狂射的远射流。
  falloffBase: 1.22,
  // falloffDistance 已由 physics.js 的 shootFalloff 双段规则接管,见该函数注释。
  falloffFloor: 0.38,
  spreadGrowthDistance: 320,
  // 防守队员贴身时射门会被封堵。第 7 轮 40→34:轨迹复盘 9 射 7 被挡,
  // 封堵圈略收,加上蓄力重炮能穿封堵(见 physics.js 的 throughBlock)。
  blockRange: 34,
  blockPowerScale: 0.38,
};

// 小随机数:截图用固定种子时人群与开球站位保持稳定。
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
