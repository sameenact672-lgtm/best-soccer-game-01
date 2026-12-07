// 场地、球员、球、比赛的全部数值常量。单位:逻辑像素与秒。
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
  shootPower: 505,
  errorChance: 0.22,
  maxErrorRadians: 0.38,
  tackleRange: 40,
  tackleCooldownSeconds: 2.4,
  tackleSuccessChance: 0.45,
};

// 门将:站在门前横向跟球,来球快时能扑,慢球直接没收再大脚开出去。
// 跟球带反应间隔与误差,不是激光制导;扑救有冷却,补射有机会。
export const KEEPER = {
  radius: 14,
  speed: 248,
  speedCpu: 208,
  homeOffset: 30,
  stepOutDistance: 170,
  stepOutMax: 16,
  diveSpeed: 340,
  diveReach: 12,
  clearMinSpeed: 300,
  saveCooldownSeconds: 0.3,
  // 玩家门将反应略快、误差略小;电脑门将稍慢半拍——平衡往玩家这边掰一点。
  reactSeconds: 0.2,
  trackError: 18,
  reactSecondsCpu: 0.26,
  trackErrorCpu: 25,
};

export const BALL = {
  radius: 11,
  friction: 0.9,
  maxSpeed: 900,
  dribbleDistance: 30,
};

export const SHOOT = {
  power: 700,
  cooldownSeconds: 0.35,
  range: 48,
  spreadRadians: 0.06,
  // 距离衰减:离门越远力量掉得越多、散布越大,远射到门前只剩滚地球。
  falloffBase: 1.12,
  falloffDistance: 560,
  falloffFloor: 0.42,
  spreadGrowthDistance: 320,
  // 防守队员贴身时射门会被封堵。
  blockRange: 40,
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
