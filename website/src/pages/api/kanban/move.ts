// POST /api/kanban/move: move a card. A drop sends the column and the card it landed in front of
// (`to`, `before`); the keyboard menu sends a column, or `dir=up|down` to swap with a neighbour.
// The reply re-renders only the column the card left and the one it joined.
import { sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import { COLUMNS, find, isColumn, moveCard, nudgeCard } from '../../../data/kanban';
import { announce, badRequest, columns, quote, visit } from './_board';

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const v = await visit(request);
  if (!v) return badRequest();
  const id = url.searchParams.get('card') ?? '';
  const to = url.searchParams.get('to');
  const dir = url.searchParams.get('dir');
  const found = find(v.board, id);
  if (!found) return new Response(null, { status: 204 });

  const from =
    dir === 'up' || dir === 'down'
      ? nudgeCard(v.board, id, dir, v.filter)
      : isColumn(to)
        ? moveCard(v.board, id, to, url.searchParams.get('before') ?? '')
        : null;
  if (!from) return new Response(null, { status: 204 });

  const now = find(v.board, id);
  if (!now) return new Response(null, { status: 204 });
  const name = COLUMNS.find((c) => c.id === now.column)?.name ?? now.column;
  const said =
    from === now.column
      ? `${quote(found.card.title)} is now ${now.index + 1} of ${v.board.columns[now.column].length} in ${name}`
      : `Moved ${quote(found.card.title)} to ${name}`;
  return sse(await columns(v, [from, now.column]), announce(said));
};
