// GET /api/kanban: the visitor's whole board, filtered by the search text and assignee they sent.
import { patchElements, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import Board from '../../../components/examples/kanban/Board.astro';
import Summary from '../../../components/examples/kanban/Summary.astro';
import { badRequest, render, visit } from './_board';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const v = await visit(request);
  if (!v) return badRequest();
  const props = { board: v.board, filter: v.filter };
  return sse(patchElements((await render(Board, props)) + (await render(Summary, props))));
};
