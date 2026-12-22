'use client';

import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Language } from './labels';

const languageSupport: Record<Language, () => Extension> = {
  C: () => cpp(),
  CPP: () => cpp(),
  JAVA: () => java(),
  PYTHON: () => python(),
  JAVASCRIPT: () => javascript(),
  TYPESCRIPT: () => javascript({ typescript: true }),
};

/**
 * Colors come from the Code style tokens, so the editor matches the page.
 * The raw tokens (--surface), not Tailwind's --color-* aliases: those are
 * fixed at :root, so inside [data-style='code'] they would still be light.
 */
const theme = EditorView.theme(
  {
    '&': { height: '100%', backgroundColor: 'var(--surface)', color: 'var(--text)' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', fontSize: '14px', lineHeight: '1.6' },
    '.cm-gutters': {
      backgroundColor: 'var(--surface)',
      color: 'var(--muted)',
      border: 'none',
    },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--sunken)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-cursor': { borderLeftColor: 'var(--text)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'color-mix(in oklab, var(--accent) 35%, transparent)',
    },
    '.cm-tooltip': { backgroundColor: 'var(--sunken)', color: 'var(--text)', border: 'none' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: 'color-mix(in oklab, var(--accent) 35%, transparent)',
      color: 'var(--text)',
    },
  },
  { dark: true },
);

/** Syntax colors for the dark Code style; each is at least 4.5:1 on its surface. */
const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.modifier], color: '#c9a2ff' },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#8ab8ff' },
    {
      tag: [t.definition(t.variableName), t.definition(t.function(t.variableName))],
      color: '#8ab8ff',
    },
    { tag: [t.string, t.special(t.string), t.regexp], color: '#9fd88a' },
    { tag: [t.number, t.bool, t.null, t.atom], color: '#f5a97f' },
    { tag: [t.typeName, t.className, t.namespace], color: '#f0cf72' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--muted)', fontStyle: 'italic' },
    { tag: t.invalid, color: 'var(--danger)' },
  ]),
);

export type CodeEditorProps = {
  value: string;
  language: Language;
  onChange: (value: string) => void;
  /** Ctrl/⌘ + ' */
  onRun: () => void;
  /** Ctrl/⌘ + Enter */
  onSubmit: () => void;
  label: string;
};

/**
 * CodeMirror 6. Tab indents; Escape then Tab leaves the editor, so keyboard
 * users are never trapped (CodeMirror's own rule).
 */
export function CodeEditor({ value, language, onChange, onRun, onSubmit, label }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageSlot = useRef(new Compartment());
  const labelSlot = useRef(new Compartment());
  // The newest handlers, without rebuilding the editor.
  const handlers = useRef({ onChange, onRun, onSubmit });
  useLayoutEffect(() => {
    handlers.current = { onChange, onRun, onSubmit };
  });

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          keymap.of([
            { key: "Mod-'", run: () => (handlers.current.onRun(), true) },
            { key: 'Mod-Enter', run: () => (handlers.current.onSubmit(), true) },
          ]),
          basicSetup,
          theme,
          highlight,
          languageSlot.current.of(languageSupport[language]()),
          labelSlot.current.of(EditorView.contentAttributes.of({ 'aria-label': label })),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) handlers.current.onChange(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
    // Built once; value and language changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    view.current?.dispatch({
      effects: [
        languageSlot.current.reconfigure(languageSupport[language]()),
        labelSlot.current.reconfigure(EditorView.contentAttributes.of({ 'aria-label': label })),
      ],
    });
  }, [language, label]);

  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value)
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={host} className="h-full min-h-80 overflow-hidden" data-testid="code-editor" />;
}
