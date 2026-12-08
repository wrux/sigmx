// Render the theme's own Astro components to HTML for sigmx to morph in, so a partial is written
// once, as a component, and not again as a string template in the endpoint.
//
// This uses Astro's container API, which Astro still exports as `experimental_AstroContainer`. It
// runs in the site process: Astro endpoints and native plugin routes, not sandboxed plugins.
import { experimental_AstroContainer as AstroContainer, type AstroContainerOptions } from 'astro/container';
import { html, type Markup, type PatchElementsOptions, patchElements, type ServerEvent } from 'sigmx/server';

/** What `Astro.props`, slots and the request look like inside the component. */
export interface RenderOptions {
  props?: Record<string, unknown>;
  slots?: Record<string, any>;
  /**
   * The endpoint's request, so `Astro.url`, `Astro.request` and cookies match the page. Optional.
   */
  request?: Request;
  /** The endpoint's `locals`, for components that read `Astro.locals`. */
  locals?: object;
  params?: Record<string, string | undefined>;
}

/** A component as Astro's compiler emits it: what `import Card from './Card.astro'` gives you. */
// biome-ignore lint/complexity/noBannedTypes: Astro's own AstroComponentFactory is a function type
export type AstroComponent = Function;

export interface ComponentRenderer {
  /** The component as an HTML string. */
  render(component: AstroComponent, o?: RenderOptions): Promise<string>;
  /** The component as a patch-elements event: morphed by id, or into `selector` with `mode`. */
  patch(component: AstroComponent, o?: RenderOptions & PatchElementsOptions): Promise<ServerEvent>;
  /** The component as an HTML response for an Astro endpoint; `selector` and `mode` travel as headers. */
  response(
    component: AstroComponent,
    o?: RenderOptions & PatchElementsOptions & { status?: number },
  ): Promise<Response>;
}

const splitPatch = <T extends PatchElementsOptions>(o: T) => {
  const { selector, mode, id, retry, ...render } = o;
  return { patch: { selector, mode, id, retry }, render };
};

/**
 * A renderer with its own container. Pass `renderers` when the components include framework
 * islands (React, Vue…); the default renderer handles `.astro` components only.
 */
export const createComponentRenderer = (options: AstroContainerOptions = {}): ComponentRenderer => {
  let container: ReturnType<typeof AstroContainer.create> | undefined;
  const render = async (component: AstroComponent, o: RenderOptions = {}): Promise<string> => {
    container ??= AstroContainer.create(options);
    return (await container).renderToString(component as any, {
      props: o.props,
      slots: o.slots,
      request: o.request,
      locals: o.locals as any,
      params: o.params,
      partial: true,
    });
  };
  return {
    render,
    patch: async (component, o = {}) => {
      const { patch, render: ro } = splitPatch(o);
      return patchElements((await render(component, ro)) as Markup, patch);
    },
    response: async (component, o = {}) => {
      const { status, ...rest } = o;
      const { patch, render: ro } = splitPatch(rest);
      return html(await render(component, ro), { selector: patch.selector, mode: patch.mode, status });
    },
  };
};

const shared = /* @__PURE__ */ createComponentRenderer();

/**
 * Render an Astro component to HTML.
 *
 * ```ts
 * import PostCard from '../../components/PostCard.astro';
 * const markup = await renderComponent(PostCard, { props: { post } });
 * ```
 */
export const renderComponent: ComponentRenderer['render'] = shared.render;

/**
 * Render an Astro component as a patch-elements event, for `sse()`, a stream, a live update or a
 * plugin route. Its root element's id decides what it replaces, unless you pass `selector`.
 *
 * ```ts
 * return sse(await componentPatch(Results, { props: { hits } }), patchSignals({ stale: false }));
 * ```
 */
export const componentPatch: ComponentRenderer['patch'] = shared.patch;

/** Render an Astro component as a plain HTML response, which the client morphs by id. */
export const componentResponse: ComponentRenderer['response'] = shared.response;
