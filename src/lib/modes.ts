export const SIM_MODES = [
  { id: 'off', ja: 'OFF', en: 'OFF' },
  { id: 'slow', ja: 'ゆっくり', en: 'Slow' },
  { id: 'normal', ja: '通常', en: 'Normal' },
  { id: 'fast', ja: '高速', en: 'Fast' },
  { id: 'buzz', ja: 'バズ', en: 'Viral' },
  { id: 'mega_viral', ja: '大バズ', en: 'Mega Viral' },
  { id: 'random', ja: 'ランダム', en: 'Random' },
  { id: 'custom', ja: 'カスタム', en: 'Custom' },
] as const;
export type SimMode = (typeof SIM_MODES)[number]['id'];
export type ExecutableMode = Exclude<SimMode, 'random'>;
export type RandomizedMode = Extract<SimMode, 'slow' | 'normal' | 'fast' | 'buzz' | 'mega_viral'>;
export function modeLabel(mode: SimMode, language: 'ja' | 'en') {
  const definition = SIM_MODES.find((item) => item.id === mode);
  if (!definition) throw new Error(`未対応のシミュレーションモード: ${mode}`);
  return definition[language];
}
export function parseMode(value: unknown): SimMode {
  if (value === 'average') return 'normal';
  if (value === 'viral') return 'buzz';
  if (typeof value === 'string' && SIM_MODES.some((item) => item.id === value))
    return value as SimMode;
  throw new Error(`未対応のシミュレーションモード: ${String(value)}`);
}
export function pickRandomMode(random: number): RandomizedMode {
  if (random < 0.25) return 'slow';
  if (random < 0.63) return 'normal';
  if (random < 0.85) return 'fast';
  if (random < 0.985) return 'buzz';
  return 'mega_viral';
}
