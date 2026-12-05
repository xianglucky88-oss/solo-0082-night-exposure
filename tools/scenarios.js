import { sample, planeTrail, planeAt } from '../stack/demo.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
import { chains, strikeMap } from '../stack/flight.js';
const input = sample(), run = createRun(input);
const settings = { threshold: .09, overrides: new Map() };
const defaultResult = () => compose(run, settings);
export const scenarios = {
  capture() { return { frames: run.corrected.length, width: run.width, height: run.height, ordered: run.corrected.map(f => f.id) }; },
  darks() { return inspect(run, defaultResult(), 38, 32); },
  correction() { return { original: run.corrected[0].raw[0], corrected: run.corrected[0].rgb[0] }; },
  normalization() { const changed = createRun({ ...input, reference: 12 }); return { short: run.corrected[0].rgb[1], long: changed.corrected[0].rgb[1] }; },
  quality() { return defaultResult().verdict.filter(row => !row.included); },
  override() { const bad = run.corrected[7].id; return compose(run, { ...settings, overrides: new Map([[bad, true]]) }).verdict[7]; },
  blend() { const result = defaultResult(); return { status: result.status, pixels: trailPixels(result.rgb).length, used: new Set(result.source).size }; },
  provenance() { const result = defaultResult(); return { vertex: inspect(run, result, 15, 15), bytes: provenance(result.source).length }; },
  empty() { return summarize(run, compose(run, { ...settings, overrides: new Map(run.corrected.map(f => [f.id, false])) })); },
  summary() { return summarize(run, defaultResult()); },
  plane() {
    const trail = planeTrail();
    const found = chains(run, trail.marks, trail.limits);
    const pending = found.chains.filter(chain => chain.pending);
    const confirmed = pending.find(chain => chain.key.includes('飞机-6')) ?? pending[0];
    const strikes = strikeMap(run, confirmed ? [confirmed] : []);
    const before = defaultResult(), after = compose(run, { ...settings, strikes });
    const [x, y] = planeAt(6).map(Math.round);
    return {
      chains: found.chains.map(chain => ({ key: chain.key, hits: chain.hits, pending: chain.pending })),
      confirmed: confirmed?.key ?? null,
      crossing: { x, y, before: inspect(run, before, x, y), after: inspect(run, after, x, y) },
      strikes: summarize(run, after).strikes,
    };
  }
};
