// LaTeX math for Markdown, rendered to HTML + MathML with KaTeX.
// Accepted delimiters:
//   inline:  \( ... \)   and   $ ... $
//   display: \[ ... \]   and   $$ ... $$
// Code spans and fenced code blocks are handled before math, so `$x$` there
// stays literal. Rendering happens at build / preview time: the browser only
// receives HTML and the KaTeX stylesheet (no client-side math script).
import katex from 'katex';

const KATEX_OPTIONS = {
  throwOnError: false,
  // KaTeX warns about non-ASCII characters in math mode by default; keep the
  // console quiet for things like Chinese text inside \text{}.
  strict: 'ignore',
  trust: false,
  output: 'htmlAndMathml',
};

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render a TeX string to KaTeX HTML. Invalid TeX is rendered in place as an
 * error (KaTeX's own error span) instead of failing the whole page.
 */
export function renderTex(tex, options = {}) {
  const source = String(tex ?? '').trim();
  const displayMode = Boolean(options.displayMode);
  try {
    return katex.renderToString(source, { ...KATEX_OPTIONS, displayMode });
  } catch (error) {
    const message = escapeHtml(error && error.message ? error.message : 'Invalid TeX');
    return `<span class="katex-error math-error" title="${message}">${escapeHtml(source)}</span>`;
  }
}

/* ---------- Delimiter scanning ---------- */

// Find `\c` (e.g. `\)`) at or after `from`, skipping any escaped backslash.
function findBackslashClose(src, from, max, closeChar) {
  let i = from;
  while (i < max - 1) {
    if (src.charCodeAt(i) === 0x5c) {
      if (src[i + 1] === closeChar) return i;
      i += 2;
      continue;
    }
    i += 1;
  }
  return -1;
}

// Find the `$` closing a single-dollar inline formula. It must not be escaped,
// must not be preceded by whitespace, and must not be followed by a digit
// (so "it costs $5 and $10" is not math).
function findDollarClose(src, from, max) {
  let i = from;
  while (i < max) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$') {
      const prev = i > from ? src[i - 1] : '';
      const next = i + 1 < max ? src[i + 1] : '';
      if (prev && !/\s/.test(prev) && !/[0-9$]/.test(next)) return i;
    }
    i += 1;
  }
  return -1;
}

// Find the `$$` closing a double-dollar formula.
function findDoubleDollarClose(src, from, max) {
  let i = from;
  while (i < max - 1) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === '$' && src[i + 1] === '$') return i;
    i += 1;
  }
  return -1;
}

/* ---------- markdown-it rules ---------- */

function mathInlineRule(state, silent) {
  const src = state.src;
  const start = state.pos;
  const max = state.posMax;
  const first = src[start];

  let type = '';
  let markup = '';
  let content = '';
  let end = -1;

  if (first === '\\') {
    const next = src[start + 1];
    if (next === '(') {
      const close = findBackslashClose(src, start + 2, max, ')');
      if (close === -1) return false;
      content = src.slice(start + 2, close);
      type = 'math_inline';
      markup = '\\(';
      end = close + 2;
    } else if (next === '[') {
      const close = findBackslashClose(src, start + 2, max, ']');
      if (close === -1) return false;
      content = src.slice(start + 2, close);
      type = 'math_display';
      markup = '\\[';
      end = close + 2;
    } else {
      return false;
    }
  } else if (first === '$') {
    if (src[start + 1] === '$') {
      const close = findDoubleDollarClose(src, start + 2, max);
      if (close === -1) return false;
      content = src.slice(start + 2, close);
      type = 'math_display';
      markup = '$$';
      end = close + 2;
    } else {
      const after = src[start + 1];
      // Opening `$` must be followed directly by the formula (no space).
      if (after === undefined || /\s/.test(after)) return false;
      const close = findDollarClose(src, start + 1, max);
      if (close === -1) return false;
      content = src.slice(start + 1, close);
      type = 'math_inline';
      markup = '$';
      end = close + 1;
    }
  } else {
    return false;
  }

  if (!content.trim()) return false;

  if (!silent) {
    const token = state.push(type, 'math', 0);
    token.markup = markup;
    token.content = content.trim();
  }
  state.pos = end;
  return true;
}

function mathBlockRule(state, startLine, endLine, silent) {
  // Four spaces of indentation is an indented code block, not math.
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const src = state.src;
  const lineText = (line) => src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);

  const first = lineText(startLine);
  let open = '';
  if (first.startsWith('$$')) open = '$$';
  else if (first.startsWith('\\[')) open = '\\[';
  else return false;
  const close = open === '$$' ? '$$' : '\\]';

  const rest = first.slice(open.length);
  const trimmedRest = rest.trim();
  const parts = [];
  let nextLine = startLine + 1;

  if (trimmedRest.endsWith(close)) {
    // Single-line display math: $$ ... $$ or \[ ... \]
    parts.push(trimmedRest.slice(0, -close.length));
  } else {
    if (trimmedRest !== '') parts.push(rest);
    let found = false;
    for (let line = startLine + 1; line < endLine; line += 1) {
      const text = lineText(line);
      const trimmed = text.trim();
      if (trimmed.endsWith(close)) {
        const before = trimmed.slice(0, -close.length);
        if (before.trim() !== '') parts.push(before);
        nextLine = line + 1;
        found = true;
        break;
      }
      parts.push(text);
    }
    if (!found) return false;
  }

  const content = parts.join('\n').trim();
  if (!content) return false;
  if (silent) return true;

  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = content;
  token.markup = open;
  token.map = [startLine, nextLine];
  state.line = nextLine;
  return true;
}

/**
 * markdown-it plugin. Registers before markdown-it's own backslash-escape and
 * fence rules so \(...\), \[...\], $...$ and $$...$$ win over them.
 */
export function mathPlugin(md) {
  md.inline.ruler.before('escape', 'math_inline', mathInlineRule);
  md.block.ruler.before('fence', 'math_block', mathBlockRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  });

  md.renderer.rules.math_inline = (tokens, idx) =>
    `<span class="math math-inline">${renderTex(tokens[idx].content, { displayMode: false })}</span>`;

  md.renderer.rules.math_display = (tokens, idx) =>
    `<span class="math math-display">${renderTex(tokens[idx].content, { displayMode: true })}</span>`;

  md.renderer.rules.math_block = (tokens, idx, _options, _env, self) =>
    `<div class="math math-block"${self.renderAttrs(tokens[idx])}>${renderTex(tokens[idx].content, { displayMode: true })}</div>\n`;
}
