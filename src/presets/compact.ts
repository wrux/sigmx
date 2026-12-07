// biome-ignore-all assist/source/organizeImports: module order is tuned for the standalone Brotli size.
import type { Plugin } from '../kernel/contracts.js';
import { applyElements } from '../plugins/server-events/apply-elements.js';
import { indicator } from '../plugins/directives/busy-flag.js';
import { ref } from '../plugins/directives/element-ref.js';
import { className } from '../plugins/directives/class-toggle.js';
import { attr } from '../plugins/directives/attribute-sync.js';
import { signals } from '../plugins/directives/declare.js';
import { onSignalPatch } from '../plugins/directives/patch-listener.js';
import { style } from '../plugins/directives/inline-style.js';
import { html } from '../plugins/directives/html.js';
import { replaceUrl } from '../plugins/directives/url-replace.js';
import { show } from '../plugins/directives/visibility.js';
import { onRaf } from '../plugins/directives/frame-loop.js';
import { on } from '../plugins/directives/event-listener.js';
import { text } from '../plugins/directives/text-content.js';
import { mask } from '../plugins/directives/mask.js';
import { cloak } from '../plugins/directives/cloak.js';
import { matchMedia } from '../plugins/directives/media-query.js';
import { removeMe } from '../plugins/directives/remove-me.js';
import { onInterval } from '../plugins/directives/timer.js';
import { customValidity } from '../plugins/directives/validity.js';
import { computed } from '../plugins/directives/derive.js';
import { effect } from '../plugins/directives/watch.js';
import { scrollIntoView } from '../plugins/directives/scroll-to.js';
import { teleport } from '../plugins/directives/teleport.js';
import { bind } from '../plugins/directives/two-way-bind.js';
import { queryString } from '../plugins/directives/url-params.js';
import { onIntersect } from '../plugins/directives/viewport.js';
import { persist } from '../plugins/directives/storage-sync.js';
import { applyState } from '../plugins/server-events/apply-state.js';
import { onResize } from '../plugins/directives/size-watch.js';
import { jsonSignals } from '../plugins/directives/state-dump.js';
import { transition } from '../plugins/directives/transition.js';
import { httpDelete, httpGet, httpPatch, httpPost, httpPut } from '../plugins/functions/request.js';
import { init } from '../plugins/directives/on-mount.js';
import { boost } from '../plugins/directives/boost.js';
import { collapse } from '../plugins/directives/collapse.js';

export const compact: Plugin[] = [
  attr,
  bind,
  className,
  computed,
  customValidity,
  effect,
  indicator,
  init,
  jsonSignals,
  matchMedia,
  on,
  onIntersect,
  onInterval,
  onRaf,
  onResize,
  onSignalPatch,
  persist,
  queryString,
  ref,
  replaceUrl,
  scrollIntoView,
  show,
  signals,
  style,
  text,
  httpDelete,
  httpGet,
  httpPatch,
  httpPost,
  httpPut,
  applyElements,
  applyState,
  boost,
  cloak,
  collapse,
  html,
  mask,
  removeMe,
  teleport,
  transition,
];
