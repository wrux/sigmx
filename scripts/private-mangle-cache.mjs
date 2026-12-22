// esbuild's default private-property names, tuned for the standalone bundle's Brotli output.
export const privateMangleCache = {
  _bad: 'd', // Computed, disjoint from Effect._onError.
  _dead: 'a', // Read on every tracker, including Computed, so it must not alias Signal._v.
  _deps: 'e',
  _dirty: 'f',
  _dispose: 'n',
  _drop: 'r', // Effect, disjoint from Signal._ver.
  _exec: 'g',
  _fn: 'i',
  _ignore: 'e', // Morph context, disjoint from Signal/Computed/Effect.
  _invalidate: 's',
  _keep: 't', // Shares Signal._v; the morph context is a separate object.
  _kids: '$',
  _onError: 'd',
  _preserve: 's', // Morph context, disjoint from Signal/Computed/Effect.
  _refresh: 'g', // Computed, disjoint from Effect._exec.
  _subs: 'o',
  _v: 't',
  _ver: 'r',
};
