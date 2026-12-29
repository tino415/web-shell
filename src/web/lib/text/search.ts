import { SearchCursor } from "@codemirror/search";
import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

export type SearchDirection = "forward" | "backward";

export interface Match {
  from: number;
  to: number;
  wrapped: boolean;
}

export interface Replacement {
  from: number;
  to: number;
  insert: string;
}

export function findMatch(
  state: EditorState,
  query: string,
  point: number,
  direction: SearchDirection,
): Match | undefined {
  const end = state.doc.length;
  if (direction === "forward") {
    const ahead = firstMatch(state, query, point, end);
    if (ahead) return { ...ahead, wrapped: false };
    const fromStart = firstMatch(state, query, 0, end);
    return fromStart && { ...fromStart, wrapped: true };
  }
  const behind = lastMatch(state, query, 0, point);
  if (behind) return { ...behind, wrapped: false };
  const fromEnd = lastMatch(state, query, 0, end);
  return fromEnd && { ...fromEnd, wrapped: true };
}

export function replacementsFrom(
  state: EditorState,
  query: string,
  replacement: string,
  from: number,
  to: number,
): Replacement[] {
  return matchesIn(state, query, from, to).map((match) => ({ ...match, insert: replacement }));
}

export function matchesIn(
  state: EditorState,
  query: string,
  from: number,
  to: number,
): { from: number; to: number }[] {
  const matches: { from: number; to: number }[] = [];
  const cursor = cursorOver(state, query, from, to);
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    matches.push({ from: step.value.from, to: step.value.to });
  }
  return matches;
}

export const setHighlightedQuery = StateEffect.define<string | undefined>();

export const highlightedQuery = StateField.define<string | undefined>({
  create: () => undefined,
  update(query, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setHighlightedQuery)) return effect.value;
    }
    return query;
  },
});

export function searchHighlighting(): Extension {
  return [highlightedQuery, matchHighlighter];
}

const matchMark = Decoration.mark({ class: "cm-search-match" });

const matchHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = decorationsOf(view);
    }

    update(update: ViewUpdate): void {
      const queryChanged =
        update.startState.field(highlightedQuery) !== update.state.field(highlightedQuery);
      if (queryChanged || update.docChanged || update.viewportChanged) {
        this.decorations = decorationsOf(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function decorationsOf(view: EditorView): DecorationSet {
  const query = view.state.field(highlightedQuery);
  if (!query) return Decoration.none;
  const ranges = view.visibleRanges.flatMap(({ from, to }) =>
    matchesIn(view.state, query, from, to).map((match) => matchMark.range(match.from, match.to)),
  );
  return Decoration.set(ranges, true);
}

function firstMatch(state: EditorState, query: string, from: number, to: number) {
  const step = cursorOver(state, query, from, to).next();
  return step.done ? undefined : { from: step.value.from, to: step.value.to };
}

function lastMatch(state: EditorState, query: string, from: number, to: number) {
  return matchesIn(state, query, from, to).at(-1);
}

function cursorOver(state: EditorState, query: string, from: number, to: number): SearchCursor {
  const foldsCase = query === query.toLowerCase();
  return new SearchCursor(
    state.doc,
    query,
    from,
    to,
    foldsCase ? (text) => text.toLowerCase() : undefined,
  );
}
