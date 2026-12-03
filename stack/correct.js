import { exposureGain } from './exposure.js';
import { saturationMask } from './clip.js';
export function correct(frame, dark, reference) {
  const gain = exposureGain(reference, frame.exposure);
  return { ...frame, clip: saturationMask(frame.raw), rgb: frame.raw.map((value, i) => Math.max(0, value - dark[i] * frame.exposure) * gain) };
}
