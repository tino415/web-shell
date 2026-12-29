import { bracketMatching, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension, Transaction } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightSpecialChars,
  keymap,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { Buffer, Editor } from "../kernel/contract";
import { plainKeys } from "./plain-keys";
import type { TextBuffer } from "./text-buffer.svelte";

export function viewExtensions(editor: Editor, buffer: Buffer, text: TextBuffer): Extension {
  return [
    EditorView.lineWrapping,
    drawSelection(),
    highlightSpecialChars({ specialChars: /\r/g }),
    highlightActiveLine(),
    bracketMatching(),
    syntaxHighlighting(themeHighlightStyle),
    textTheme,
    plainKeymap(editor, buffer, text),
    EditorView.inputHandler.of((_view, _from, _to, typed) => {
      if (editor.keys.offerTypedText(typed)) return true;
      return buffer.readOnly;
    }),
    EditorView.updateListener.of((update) => {
      if (update.transactions.some(isTypedEdit)) editor.clearEcho();
    }),
    EditorView.contentAttributes.of({ "data-testid": "text-input", "aria-label": buffer.name }),
  ];
}

function isTypedEdit(transaction: Transaction): boolean {
  return transaction.isUserEvent("input") || transaction.isUserEvent("delete");
}

function plainKeymap(editor: Editor, buffer: Buffer, text: TextBuffer): Extension {
  return keymap.of(
    plainKeys.map((key) => ({
      key: key.codeMirrorKey,
      run: () => {
        if (key.edits && buffer.readOnly) return true;
        if (key.edits) editor.clearEcho();
        try {
          key.run(text);
        } catch (error) {
          editor.report(error);
        }
        return true;
      },
    })),
  );
}

const themeHighlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword], color: "var(--ansi-5)" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--ansi-2)" },
  { tag: [tags.number, tags.bool, tags.atom, tags.null], color: "var(--ansi-3)" },
  { tag: [tags.comment, tags.meta], color: "var(--color-muted)", fontStyle: "italic" },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: "var(--ansi-4)",
  },
  { tag: [tags.definition(tags.variableName), tags.labelName], color: "var(--ansi-12)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--ansi-6)" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--ansi-14)" },
  { tag: [tags.tagName, tags.heading], color: "var(--ansi-1)", fontWeight: "bold" },
  { tag: [tags.operator, tags.punctuation], color: "var(--ansi-7)" },
  { tag: [tags.link, tags.url], color: "var(--color-accent)", textDecoration: "underline" },
  { tag: tags.inserted, color: "var(--color-ok)" },
  { tag: tags.deleted, color: "var(--color-fail)" },
  { tag: tags.invalid, color: "var(--color-fail)" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "bold" },
]);

const textTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--color-text)",
    backgroundColor: "var(--color-bg)",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono)", overflow: "auto" },
  ".cm-content": { caretColor: "var(--color-accent)", padding: "var(--space-2) 0" },
  ".cm-line": { padding: "0 var(--space-2)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-accent)" },
  ".cm-activeLine": { backgroundColor: "var(--color-surface)" },
  ".cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
    { backgroundColor: "var(--color-border)" },
  ".cm-matchingBracket": { outline: "1px solid var(--color-accent)" },
  ".cm-nonmatchingBracket": { outline: "1px solid var(--color-fail)" },
  ".cm-search-match": {
    backgroundColor: "var(--color-raised)",
    outline: "1px solid var(--color-warn)",
  },
});
