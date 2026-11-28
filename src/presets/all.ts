// biome-ignore-all assist/source/organizeImports: module order is tuned, see below
import type { Plugin } from '../kernel/contracts.js';
// The import order decides the order of modules in the script-tag build, and brotli compresses it
// about 85 bytes better than alphabetical order. Plugins have no import-time side effects, so the
// order changes nothing else. `node scripts/tune-order.mjs --write` searches for a better one.
import { applyElements } from '../plugins/server-events/apply-elements.js';
import { indicator } from '../plugins/directives/busy-flag.js';
import { ref } from '../plugins/directives/element-ref.js';
import { className } from '../plugins/directives/class-toggle.js';
import { cloak } from '../plugins/directives/cloak.js';
import { attr } from '../plugins/directives/attribute-sync.js';
import { signals } from '../plugins/directives/declare.js';
import { computed } from '../plugins/directives/derive.js';
import { on } from '../plugins/directives/event-listener.js';
import { onRaf } from '../plugins/directives/frame-loop.js';
import { style } from '../plugins/directives/inline-style.js';
import { html } from '../plugins/directives/html.js';
import { onSignalPatch } from '../plugins/directives/patch-listener.js';
import { matchMedia } from '../plugins/directives/media-query.js';
import { applyState } from '../plugins/server-events/apply-state.js';
import { text } from '../plugins/directives/text-content.js';
import { persist } from '../plugins/directives/storage-sync.js';
import { teleport } from '../plugins/directives/teleport.js';
import { mask } from '../plugins/directives/mask.js';
import { removeMe } from '../plugins/directives/remove-me.js';
import { onInterval } from '../plugins/directives/timer.js';
import { customValidity } from '../plugins/directives/validity.js';
import { effect } from '../plugins/directives/watch.js';
import { show } from '../plugins/directives/visibility.js';
import { bind } from '../plugins/directives/two-way-bind.js';
import { onIntersect } from '../plugins/directives/viewport.js';
import { replaceUrl } from '../plugins/directives/url-replace.js';
import { onResize } from '../plugins/directives/size-watch.js';
import { jsonSignals } from '../plugins/directives/state-dump.js';
import { scrollIntoView } from '../plugins/directives/scroll-to.js';
import { peek } from '../plugins/functions/untracked-read.js';
import { dispatch } from '../plugins/functions/dispatch.js';
import { setAll } from '../plugins/functions/bulk-set.js';
import { toggleAll } from '../plugins/functions/bulk-toggle.js';
import { fit } from '../plugins/functions/range-map.js';
import { clipboard } from '../plugins/functions/copy-text.js';
import { queryString } from '../plugins/directives/url-params.js';
import { animate } from '../plugins/directives/tween.js';
import { intl } from '../plugins/functions/locale-format.js';
import { transition } from '../plugins/directives/transition.js';
import { httpDelete, httpGet, httpPatch, httpPost, httpPut } from '../plugins/functions/request.js';
import { init } from '../plugins/directives/on-mount.js';
import { boost } from '../plugins/directives/boost.js';
import { collapse } from '../plugins/directives/collapse.js';
import { confirm } from '../plugins/functions/confirm.js';
import { websocket } from '../plugins/functions/websocket.js';

export const all: Plugin[] = [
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
  clipboard,
  fit,
  intl,
  peek,
  setAll,
  toggleAll,
  animate,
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
  confirm,
  dispatch,
  websocket,
];
