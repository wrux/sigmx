import fc from 'fast-check';

export { fc };
export const check = (property, runs = process.env.SIGMX_RUNS ?? 80) =>
  fc.assert(property, {
    seed: Number(process.env.SIGMX_SEED ?? 1234567),
    numRuns: Number(runs),
    ...(process.env.SIGMX_PATH ? { path: process.env.SIGMX_PATH } : {}),
  });
