import { flag } from './quality.js';

export const LEVELING_BLOCK = Object.freeze(['no-plane', 'insufficient', 'recheck']);

// 背景校平无法定出合格平面、样本不足或复测超差时为硬闸门，手动保留不能绕过。
export function selection(run, settings) {
  if (!Number.isFinite(settings.threshold) || settings.threshold < 0 || settings.threshold > 1) throw Error('天空阈值应在 0–1 之间');
  return run.quality.map((entry, index) => {
    const issue = flag(entry, settings.threshold);
    const override = settings.overrides.get(entry.id) ?? null;
    const blocked = LEVELING_BLOCK.includes(issue);
    return { ...entry, issue, blocked, blockedReason: blocked ? entry.leveling ?? 'background' : null, override, included: blocked ? false : override ?? issue === null };
  });
}
