import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import { appT } from '@daily/core/i18n';
import type { Lang } from '../../shared/types';
import {
  Decoration,
  EditorView,
  drawSelection,
  dropCursor,
  keymap,
  placeholder,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';

export type FormatAction =
  | 'h2'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'mark'
  | 'quote'
  | 'code'
  | 'codeblock'
  | 'link'
  | 'list'
  | 'ordered'
  | 'task'
  | 'hr';

export interface MarkdownEditorHandle {
  focus(): void;
  getValue(): string;
  format(action: FormatAction): void;
  insertImages(paths: string[]): void;
  /** Move the caret to a 1-based source line, centre it and flash the block briefly. */
  revealLine(line: number, endLine?: number): void;
}

interface MarkdownEditorProps {
  initialDoc: string;
  lang: Lang;
  /** Overrides the default entry placeholder (e.g. for a new thought). */
  placeholder?: string;
  onChange: (value: string) => void;
  onImageFile: (file: File) => Promise<string | null>;
}

const markdownHighlight = HighlightStyle.define([
  {
    tag: t.heading1,
    fontFamily: 'var(--font-sans)',
    fontWeight: '600',
    fontSize: '1.62em',
    lineHeight: '1.25',
    letterSpacing: '-0.03em',
    color: 'var(--ink)',
  },
  {
    tag: t.heading2,
    fontFamily: 'var(--font-sans)',
    fontWeight: '600',
    fontSize: '1.3em',
    lineHeight: '1.3',
    letterSpacing: '-0.025em',
    color: 'var(--ink)',
  },
  {
    tag: [t.heading3, t.heading4, t.heading5, t.heading6],
    fontFamily: 'var(--font-sans)',
    fontWeight: '600',
    fontSize: '1.08em',
    letterSpacing: '-0.015em',
    color: 'var(--ink)',
  },
  { tag: t.strong, fontWeight: '700', color: 'var(--ink)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through', color: 'var(--ink-faint)' },
  { tag: t.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.82em', color: 'var(--ink-soft)' },
  { tag: [t.link, t.url], color: 'var(--accent)' },
  { tag: t.quote, color: 'var(--ink-soft)', fontStyle: 'italic' },
  { tag: t.contentSeparator, color: 'var(--line-strong)' },
  { tag: [t.processingInstruction, t.meta, t.labelName], color: 'var(--ink-faint)' },
]);

// Temporary highlight used when the preview jumps to a source block.
const jumpHighlightEffect = StateEffect.define<{ fromLine: number; toLine: number } | null>();

const jumpHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(jumpHighlightEffect)) continue;
      if (!effect.value) return Decoration.none;
      const doc = tr.state.doc;
      const from = Math.min(Math.max(1, effect.value.fromLine), doc.lines);
      const to = Math.min(Math.max(from, effect.value.toLine), doc.lines);
      const ranges = [];
      for (let n = from; n <= to; n += 1) {
        ranges.push(Decoration.line({ class: 'cm-jump-target' }).range(doc.line(n).from));
      }
      return Decoration.set(ranges, true);
    }
    return deco.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const editorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'transparent',
      color: 'var(--ink)',
      fontSize: '17px',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-serif)',
      lineHeight: '1.8',
      overflow: 'auto',
      scrollbarWidth: 'thin',
      scrollbarColor: 'var(--line-strong) transparent',
    },
    '.cm-content': {
      maxWidth: '760px',
      margin: '0 auto',
      padding: '34px 42px 160px 44px',
      caretColor: 'var(--accent)',
      letterSpacing: '-0.002em',
    },
    '.cm-line': { padding: '0 2px' },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent)',
      borderLeftWidth: '2px',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--selection)',
    },
    '.cm-selectionMatch': { backgroundColor: 'var(--accent-soft)' },
    '.cm-placeholder': { color: 'var(--ink-faint)', fontStyle: 'normal' },
    '.cm-searchMatch': { backgroundColor: 'var(--mark-bg)', outline: '1px solid var(--line-strong)' },
    '.cm-panels': {
      backgroundColor: 'var(--paper-soft)',
      color: 'var(--ink)',
      fontFamily: 'var(--font-sans)',
      fontSize: '12.5px',
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' },
    '.cm-textfield': {
      border: '1px solid var(--line-strong)',
      borderRadius: '4px',
      backgroundColor: 'var(--paper-raised)',
      color: 'var(--ink)',
    },
    '.cm-button': {
      border: '1px solid var(--line)',
      borderRadius: '4px',
      backgroundImage: 'none',
      backgroundColor: 'var(--paper-raised)',
      color: 'var(--ink)',
    },
  },
  { dark: false }
);

function leadingBreaks(before: string): string {
  if (!before) return '';
  if (before.endsWith('\n\n')) return '';
  if (before.endsWith('\n')) return '\n';
  return '\n\n';
}

function wrapSelection(view: EditorView, before: string, after: string, placeholderText: string): void {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const content = selected || placeholderText;
  const insert = `${before}${content}${after}`;
  const selFrom = from + before.length;
  const selTo = selFrom + content.length;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: selFrom, head: selTo },
    scrollIntoView: true,
  });
  view.focus();
}

function toggleLinePrefix(view: EditorView, prefix: string, alternatives: string[] = []): void {
  const { from, to } = view.state.selection.main;
  const firstLine = view.state.doc.lineAt(from).number;
  const lastLine = view.state.doc.lineAt(to).number;
  const lines = [];
  for (let n = firstLine; n <= lastLine; n += 1) lines.push(view.state.doc.line(n));
  const allHave = lines.every((line) => line.text.startsWith(prefix) || line.text.trim() === '');
  const candidates = [prefix, ...alternatives].sort((a, b) => b.length - a.length);
  const changes = lines.map((line) => {
    const text = line.text;
    if (allHave) {
      return { from: line.from, to: line.from + prefix.length, insert: '' };
    }
    if (!text.trim()) {
      return { from: line.from, to: line.to, insert: prefix };
    }
    let stripped = text;
    for (const candidate of candidates) {
      if (stripped.startsWith(candidate)) {
        stripped = stripped.slice(candidate.length);
        break;
      }
    }
    return { from: line.from, to: line.to, insert: `${prefix}${stripped}` };
  });
  view.dispatch({ changes, scrollIntoView: true });
  view.focus();
}

function insertCodeBlock(view: EditorView, lang: Lang = 'en'): void {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const content = selected || appT(lang, 'editor.placeholders.code');
  const lead = leadingBreaks(view.state.sliceDoc(0, from));
  const insert = `${lead}\`\`\`\n${content}\n\`\`\`\n`;
  const contentStart = from + lead.length + 4;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: contentStart, head: contentStart + content.length },
    scrollIntoView: true,
  });
  view.focus();
}

function insertLink(view: EditorView, lang: Lang = 'en'): void {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to) || appT(lang, 'editor.placeholders.link');
  const insert = `[${selected}](https://)`;
  const urlStart = from + 1 + selected.length + 2;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: urlStart, head: urlStart + 'https://'.length },
    scrollIntoView: true,
  });
  view.focus();
}

function insertHorizontalRule(view: EditorView): void {
  const { from, to } = view.state.selection.main;
  const lead = leadingBreaks(view.state.sliceDoc(0, from));
  const insert = `${lead}---\n`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
  });
  view.focus();
}

export function runFormat(view: EditorView, action: FormatAction, lang: Lang = 'en'): void {
  const sample = (name: string) => appT(lang, `editor.placeholders.${name}`);
  switch (action) {
    case 'h2':
      toggleLinePrefix(view, '## ', ['# ', '### ', '#### ', '##### ', '###### ']);
      break;
    case 'bold':
      wrapSelection(view, '**', '**', sample('bold'));
      break;
    case 'italic':
      wrapSelection(view, '*', '*', sample('italic'));
      break;
    case 'strike':
      wrapSelection(view, '~~', '~~', sample('strike'));
      break;
    case 'mark':
      wrapSelection(view, '==', '==', sample('mark'));
      break;
    case 'quote':
      toggleLinePrefix(view, '> ');
      break;
    case 'code':
      wrapSelection(view, '`', '`', sample('code'));
      break;
    case 'codeblock':
      insertCodeBlock(view, lang);
      break;
    case 'link':
      insertLink(view, lang);
      break;
    case 'list':
      toggleLinePrefix(view, '- ', ['* ', '+ ', '1. ', '- [ ] ', '- [x] ']);
      break;
    case 'ordered':
      toggleLinePrefix(view, '1. ', ['- ', '* ', '+ ', '- [ ] ']);
      break;
    case 'task':
      toggleLinePrefix(view, '- [ ] ', ['- [x] ', '- [X] ', '- ', '* ']);
      break;
    case 'hr':
      insertHorizontalRule(view);
      break;
    default:
      break;
  }
}

export function insertImagePaths(view: EditorView, paths: string[], lang: Lang = 'en'): void {
  if (!paths.length) return;
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to).trim();
  const lead = selected ? '' : leadingBreaks(view.state.sliceDoc(0, from));
  const alt = selected || appT(lang, 'editor.imageAlt');
  const lines = paths.map((assetPath) => `![${alt}](${assetPath})`);
  const insert = `${lead}${lines.join('\n')}\n`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
  });
  view.focus();
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor({ initialDoc, lang, placeholder: placeholderText, onChange, onImageFile }, ref) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const onChangeRef = useRef(onChange);
    const onImageFileRef = useRef(onImageFile);
    const initialDocRef = useRef(initialDoc);
    const langRef = useRef(lang);
    langRef.current = lang;
    const placeholderTextRef = useRef(placeholderText);
    placeholderTextRef.current = placeholderText;
    const placeholderCompartment = useRef<Compartment | null>(null);
    if (!placeholderCompartment.current) placeholderCompartment.current = new Compartment();
    onChangeRef.current = onChange;
    onImageFileRef.current = onImageFile;

    useEffect(() => {
      if (!viewRef.current || !placeholderCompartment.current) return;
      viewRef.current.dispatch({
        effects: placeholderCompartment.current.reconfigure(
          placeholder(placeholderTextRef.current || appT(lang, 'editor.placeholder'))
        ),
      });
    }, [lang, placeholderText]);

    useEffect(() => {
      if (!hostRef.current) return undefined;
      const placeholderSlot = placeholderCompartment.current as Compartment;

      const handleImageFile = async (view: EditorView, file: File) => {
        const path = await onImageFileRef.current(file);
        if (path) insertImagePaths(view, [path], langRef.current);
      };

      const state = EditorState.create({
        doc: initialDocRef.current,
        extensions: [
          history(),
          drawSelection(),
          dropCursor(),
          indentOnInput(),
          EditorView.lineWrapping,
          EditorState.allowMultipleSelections.of(true),
          search({ top: true }),
          highlightSelectionMatches(),
          syntaxHighlighting(markdownHighlight),
          markdown({
            base: markdownLanguage,
            codeLanguages: languages,
          }),
          editorTheme,
          jumpHighlightField,
          placeholderSlot.of(placeholder(placeholderTextRef.current || appT(langRef.current, 'editor.placeholder'))),
          keymap.of([
            { key: 'Mod-b', run: (view) => { runFormat(view, 'bold', langRef.current); return true; } },
            { key: 'Mod-i', run: (view) => { runFormat(view, 'italic', langRef.current); return true; } },
            { key: 'Mod-k', run: (view) => { runFormat(view, 'link', langRef.current); return true; } },
            {
              key: 'Mod-Shift-x',
              run: (view) => {
                runFormat(view, 'strike', langRef.current);
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            indentWithTab,
          ]),
          EditorView.domEventHandlers({
            paste(event, view) {
              const items = event.clipboardData?.items;
              if (!items) return false;
              for (const item of Array.from(items)) {
                if (item.kind === 'file' && item.type.startsWith('image/')) {
                  const file = item.getAsFile();
                  if (!file) continue;
                  event.preventDefault();
                  void handleImageFile(view, file);
                  return true;
                }
              }
              return false;
            },
            drop(event, view) {
              const files = Array.from(event.dataTransfer?.files || []).filter((file) =>
                file.type.startsWith('image/')
              );
              if (!files.length) return false;
              event.preventDefault();
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos != null) {
                view.dispatch({ selection: { anchor: pos } });
              }
              void (async () => {
                const paths: string[] = [];
                for (const file of files) {
                  const path = await onImageFileRef.current(file);
                  if (path) paths.push(path);
                }
                if (paths.length) insertImagePaths(view, paths, langRef.current);
              })();
              return true;
            },
          }),
          EditorView.updateListener.of((update: ViewUpdate) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      });

      const view = new EditorView({ state, parent: hostRef.current });
      viewRef.current = view;
      return () => {
        if (flashTimerRef.current) {
          clearTimeout(flashTimerRef.current);
          flashTimerRef.current = null;
        }
        view.destroy();
        viewRef.current = null;
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        focus() {
          viewRef.current?.focus();
        },
        getValue() {
          return viewRef.current?.state.doc.toString() ?? initialDocRef.current;
        },
        format(action: FormatAction) {
          if (viewRef.current) runFormat(viewRef.current, action, langRef.current);
        },
        insertImages(paths: string[]) {
          if (viewRef.current) insertImagePaths(viewRef.current, paths, langRef.current);
        },
        revealLine(line: number, endLine?: number) {
          const view = viewRef.current;
          if (!view) return;
          const doc = view.state.doc;
          const fromNumber = Math.min(Math.max(1, Math.trunc(line) || 1), doc.lines);
          const requestedEnd = Math.trunc(endLine ?? fromNumber) || fromNumber;
          const toNumber = Math.min(Math.max(fromNumber, requestedEnd), doc.lines);
          const from = doc.line(fromNumber);
          view.dispatch({
            selection: { anchor: from.from },
            effects: [
              EditorView.scrollIntoView(from.from, { y: 'center' }),
              jumpHighlightEffect.of({ fromLine: fromNumber, toLine: toNumber }),
            ],
          });
          view.focus();
          if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
          flashTimerRef.current = setTimeout(() => {
            flashTimerRef.current = null;
            viewRef.current?.dispatch({ effects: jumpHighlightEffect.of(null) });
          }, 1500);
        },
      }),
      []
    );

    return <div className="editor-host" ref={hostRef} />;
  }
);
