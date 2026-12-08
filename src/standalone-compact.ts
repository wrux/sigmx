import { createSigmx } from './kernel/index.js';
import { compact } from './presets/compact.js';

export const sigmx = createSigmx({ plugins: compact });
(globalThis as any).sigmx = sigmx;
