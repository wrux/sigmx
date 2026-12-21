// A named control can mask even a form's DOM methods. Keep other targets' own implementations.
export const methods = <T extends EventTarget>(target: T) =>
  target instanceof HTMLFormElement ? HTMLFormElement.prototype : target;

type Method<T, K extends keyof T> = Extract<T[K], (...args: any[]) => any>;
export const dom = <T extends EventTarget, K extends keyof T>(
  target: T,
  key: K,
  ...args: Parameters<Method<T, K>>
): ReturnType<Method<T, K>> => ((methods(target) as T)[key] as Method<T, K>).call(target, ...args);
