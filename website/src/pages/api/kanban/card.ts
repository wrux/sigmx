// /api/kanban/card: one card.
//   GET    ?id        the editor, sent into the sheet
//   POST   ?column    add a card (its title in ?title); ?restore=1 puts back the last deleted card
//   PUT    ?id        save the editor's form
//   DELETE ?id        delete it, with a toast offering Undo
import { patchElements, sse } from '@sigmx/astro/server';
import type { APIRoute } from 'astro';
import Editor from '../../../components/examples/kanban/Editor.astro';
import {
  addCard,
  COLUMNS,
  deleteCard,
  find,
  isColumn,
  LABELS,
  PEOPLE,
  PRIORITIES,
  type Priority,
  restoreCard,
  visible,
} from '../../../data/kanban';
import { announce, badRequest, columns, focus, quote, render, toast, visit } from './_board';

export const prerender = false;
const columnName = (id: string) => COLUMNS.find((c) => c.id === id)?.name ?? id;

export const GET: APIRoute = async ({ request, url }) => {
  const v = await visit(request);
  if (!v) return badRequest();
  const found = find(v.board, url.searchParams.get('id') ?? '');
  if (!found) return sse(await toast('That card no longer exists'));
  const editor = await render(Editor, { card: found.card, column: found.column, boardId: v.boardId, filter: v.filter });
  return sse(patchElements(editor));
};

export const POST: APIRoute = async ({ request, url }) => {
  const v = await visit(request);
  if (!v) return badRequest();

  if (url.searchParams.has('restore')) {
    const t = restoreCard(v.board);
    if (!t) return sse(await toast('Nothing to undo'));
    return sse(
      await columns(v, [t.column]),
      await toast(`Restored ${quote(t.card.title)}`),
      announce(`Restored ${quote(t.card.title)}`),
      focus(`#kb-trigger-${t.card.id}`),
    );
  }

  const column = url.searchParams.get('column');
  const title = (url.searchParams.get('title') ?? '').trim().slice(0, 140);
  if (!isColumn(column) || !title) return new Response(null, { status: 204 });
  const card = addCard(v.board, column, title);
  const shown = visible(v.board, column, v.filter).includes(card);
  return sse(
    await columns(v, [column], card.id),
    announce(`Added ${quote(title)} to ${columnName(column)}${shown ? '' : ', hidden by the current filter'}`),
    // The form closes on submit; put focus on the new card (or back on the column's add button).
    focus(shown ? `#kb-trigger-${card.id}` : `#kb-add-${column}`),
  );
};

export const PUT: APIRoute = async ({ request, url }) => {
  const v = await visit(request);
  if (!v) return badRequest();
  const found = find(v.board, url.searchParams.get('id') ?? '');
  if (!found) return sse(await toast('That card no longer exists'));
  const s = v.signals;
  const card = found.card;
  const title = String(s.title ?? '')
    .trim()
    .slice(0, 140);
  if (title) card.title = title;
  card.description = String(s.description ?? '')
    .trim()
    .slice(0, 2000);
  card.assignee = PEOPLE.some((p) => p.id === s.assignee) ? s.assignee : '';
  if (PRIORITIES.some((p) => p.id === s.priority)) card.priority = s.priority as Priority;
  card.due = /^\d{4}-\d{2}-\d{2}$/.test(String(s.due)) ? s.due : '';
  // A single checked box arrives as a string, several as a list.
  const labels = ([] as unknown[]).concat(s.labels ?? []).map(String);
  card.labels = LABELS.map((l) => l.id).filter((id) => labels.includes(id));
  // A new status moves the card to the end of that column.
  if (isColumn(s.column) && s.column !== found.column) {
    v.board.columns[found.column].splice(found.index, 1);
    v.board.columns[s.column].push(card);
  }
  const now = find(v.board, card.id) ?? found;
  return sse(await columns(v, [found.column, now.column]), announce(`Saved ${quote(card.title)}`));
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const v = await visit(request);
  if (!v) return badRequest();
  const id = url.searchParams.get('id') ?? '';
  const shown = (() => {
    const f = find(v.board, id);
    return f ? visible(v.board, f.column, v.filter) : [];
  })();
  const gone = deleteCard(v.board, id);
  if (!gone) return new Response(null, { status: 204 });
  // Focus the card that took its place, the one above it, or the column's add button.
  const at = shown.findIndex((c) => c.id === id);
  const next = shown[at + 1] ?? shown[at - 1];
  return sse(
    await columns(v, [gone.column]),
    await toast(`Deleted ${quote(gone.card.title)}`, true),
    announce(`Deleted ${quote(gone.card.title)}. Undo is in the toast.`),
    focus(next ? `#kb-trigger-${next.id}` : `#kb-add-${gone.column}`),
  );
};
