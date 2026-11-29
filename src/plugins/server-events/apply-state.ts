import { srv } from '../def.js';

/**
 * Server event `patch-signals`: `signals {json}` merged into the store; `onlyIfMissing true` keeps existing values.
 * The payload must be JSON: server text is never run as code.
 */
export const applyState = srv('patch-signals', (runtime, { signals, onlyIfMissing }) => {
  if (signals) runtime.store.merge(JSON.parse(signals), { ifMissing: onlyIfMissing === 'true' });
});
