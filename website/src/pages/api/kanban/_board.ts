// Shared by the kanban endpoints (the leading underscore keeps Astro from routing it): read the
// visitor's board and filter from the request, and render columns, the summary and the toast.
import { patchElements, readSignals, type ServerEvent } from '@sigmx/astro/server';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import Column from '../../../components/examples/kanban/Column.astro';
import Summary from '../../../components/examples/kanban/Summary.astro';
import Toast from '../../../components/examples/kanban/Toast.astro';
import { type Board, COLUMNS, type ColumnId, type Filter, getBoard, visible } from '../../../data/kanban';

let container: Promise<AstroContainer> | undefined;
export const render = async (component: any, props: Record<string, unknown>) => {
  container ??= AstroContainer.create();
  return (await container).renderToString(component, { props });
};

export interface Visit {
  signals: Record<string, any>;
  board: Board;
  boardId: string;
  filter: Filter;
}

/** The request's signals, board and filter, or null when the board id is missing or malformed. */
export const visit = async (request: Request): Promise<Visit | null> => {
  const signals = await readSignals(request);
  const board = getBoard(signals.boardId);
  if (!board) return null;
  const filter = {
    q: String(signals.q ?? '')
      .trim()
      .slice(0, 100),
    who: String(signals.who ?? ''),
  };
  return { signals, board, boardId: signals.boardId, filter };
};

export const badRequest = () => new Response('Unknown board', { status: 400 });

/** One patch carrying the given columns (each morphed by its id) and the summary line. */
export const columns = async (
  { board, filter }: Visit,
  ids: (ColumnId | null)[],
  fresh?: string,
): Promise<ServerEvent> => {
  const today = new Date().toISOString().slice(0, 10);
  const parts = await Promise.all(
    COLUMNS.filter((c) => ids.includes(c.id)).map((column) =>
      render(Column, {
        column,
        cards: visible(board, column.id, filter),
        total: board.columns[column.id].length,
        today,
        fresh,
      }),
    ),
  );
  parts.push(await render(Summary, { board, filter }));
  return patchElements(parts.join(''));
};

export const toast = async (message: string, undo = false) => patchElements(await render(Toast, { message, undo }));

/** Read out by the registry's announce plugin, for screen-reader users. */
export const announce = (message: string): ServerEvent => ({ event: 'sigmx-announce', lines: [`message ${message}`] });

/** Moved by the registry's focus plugin, so focus never falls back to <body> when a card goes. */
export const focus = (selector: string): ServerEvent => ({ event: 'sigmx-focus', lines: [`selector ${selector}`] });

export const quote = (s: string) => `“${s.length > 48 ? `${s.slice(0, 47)}…` : s}”`;
