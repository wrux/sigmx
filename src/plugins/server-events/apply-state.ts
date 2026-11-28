import { srv } from '../def.js';

/**
 * Server event `patch-signals`: `signals {json}` merged into the store; `onlyIfMissing true` keeps existing values.
 * A payload that is not JSON is evaluated as a JavaScript object literal (`{ a: 1 }`). That holds for events
 * (streams, `@ws`, `runtime.handle`); the request client refuses an `application/json` reply that is not JSON.
 */
export const applyState = srv('patch-signals', (runtime, { signals, onlyIfMissing }) => {
  if (!signals) return;
  let patch: Record<string, unknown>;
  try {
    patch = JSON.parse(signals);
  } catch {
    patch = runtime.compiler([], `return (${signals})`)();
  }
  runtime.store.merge(patch, { ifMissing: onlyIfMissing === 'true' });
});
