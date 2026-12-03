import { flag } from './quality.js';
export function selection(run, settings) {
  if (!Number.isFinite(settings.threshold) || settings.threshold < 0 || settings.threshold > 1) throw Error('天空阈值应在 0–1 之间');
  return run.quality.map(entry => {
    const issue = flag(entry, settings.threshold);
    const override = settings.overrides.get(entry.id) ?? null;
    return { ...entry, issue, override, included: override ?? issue === null };
  });
}
