import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import taskLists from 'markdown-it-task-lists';
import mark from 'markdown-it-mark';
import hljs from 'highlight.js/lib/common';
import { normalizeLang, sharedT } from './i18n.js';
import { mathPlugin } from './math.js';

let mdInstance = null;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function slugifyHeading(text) {
  const slug = String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'section';
}

function inlineText(token) {
  let out = '';
  for (const child of token.children || []) {
    if (child.type === 'text' || child.type === 'code_inline') out += child.content;
    else if (child.type === 'math_inline' || child.type === 'math_display') out += child.content;
    else if (child.type === 'image') out += child.content || '';
    else if (child.type === 'softbreak' || child.type === 'hardbreak') out += ' ';
    else if (child.type === 'html_inline') out += child.content.replace(/<[^>]+>/g, '');
    else if (child.children) out += inlineText(child);
  }
  return out.trim();
}

function calloutRule(state) {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length - 2; i += 1) {
    if (tokens[i].type !== 'blockquote_open') continue;
    if (tokens[i + 1].type !== 'paragraph_open') continue;
    const inline = tokens[i + 2];
    if (inline.type !== 'inline' || !inline.children || inline.children.length === 0) continue;

    const first = inline.children[0];
    if (first.type !== 'text') continue;
    const match = first.content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\n?[ \t]*)?/i);
    if (!match) continue;

    const type = match[1].toLowerCase();
    first.content = first.content.slice(match[0].length);
    let children = inline.children;
    if (first.content === '') {
      children.shift();
      if (children[0] && (children[0].type === 'softbreak' || children[0].type === 'hardbreak')) {
        children.shift();
      }
    }
    inline.children = children;
    tokens[i].attrJoin('class', `callout callout-${type}`);
    if (tokens[i].meta == null) tokens[i].meta = {};
    tokens[i].meta.callout = type;

    const lang = normalizeLang(state.env && state.env.lang);
    const titleToken = new state.Token('html_block', '', 0);
    titleToken.content = `<div class="callout-title" data-i18n="callout.${type}">${sharedT(lang, `callout.${type}`)}</div>\n`;
    titleToken.block = true;
    tokens.splice(i + 1, 0, titleToken);
    i += 1;
  }
}

function headingRule(state) {
  const env = state.env;
  env.headings = [];
  const used = new Set();
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type !== 'heading_open') continue;
    const level = Number(token.tag.slice(1));
    const inline = tokens[i + 1];
    const text = inline && inline.type === 'inline' ? inlineText(inline) : '';
    const base = slugifyHeading(text);
    let slug = base;
    let n = 1;
    while (used.has(slug)) {
      n += 1;
      slug = `${base}-${n}`;
    }
    used.add(slug);
    token.attrSet('id', slug);
    env.headings.push({ level, text: text || base, slug });
  }
}

// Block tokens that get `data-source-line` / `data-source-end-line` attributes
// (1-based, end inclusive) when rendering with `sourceLines: true`. The desktop
// preview uses them to jump from a double-clicked element to its Markdown source.
const SOURCE_LINE_TOKENS = new Set([
  'paragraph_open',
  'heading_open',
  'blockquote_open',
  'bullet_list_open',
  'ordered_list_open',
  'list_item_open',
  'table_open',
  'hr',
  'fence',
  'code_block',
  'math_block',
]);

function sourceLineRule(state) {
  if (!state.env || !state.env.sourceLines) return;
  for (const token of state.tokens) {
    if (!SOURCE_LINE_TOKENS.has(token.type) || !Array.isArray(token.map) || token.map.length < 2) continue;
    const [start, end] = token.map;
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    token.attrSet('data-source-line', String(start + 1));
    token.attrSet('data-source-end-line', String(end));
  }
}

function resolveImageSrc(src, env) {
  if (!src) return src;
  if (typeof env.imageResolver === 'function') return env.imageResolver(src);
  if (src.startsWith('/images/') && env.assetBase) {
    const prefix = env.assetBase.endsWith('/') ? env.assetBase : `${env.assetBase}/`;
    return `${prefix}${src.slice('/images/'.length)}`;
  }
  return src;
}

function renderCodeBlock(str, lang, md, renderLang = 'en', attrs = '') {
  const rawLang = String(lang || '').trim().split(/\s+/)[0] || '';
  let highlighted = md.utils.escapeHtml(str);
  let className = 'hljs';
  if (rawLang && rawLang.toLowerCase() !== 'text' && hljs.getLanguage(rawLang)) {
    try {
      highlighted = hljs.highlight(str, { language: rawLang, ignoreIllegals: true }).value;
      className += ` language-${md.utils.escapeHtml(rawLang)}`;
    } catch {
      // Fall back to escaped plain text.
    }
  }
  const label = md.utils.escapeHtml(rawLang || 'text');
  const copyLabel = md.utils.escapeHtml(sharedT(renderLang, 'code.copy'));
  return (
    `<div class="code-block" data-lang="${label}"${attrs}>` +
    `<div class="code-bar"><span class="code-lang">${label}</span>` +
    `<button type="button" class="code-copy" data-copy-code data-i18n="code.copy">${copyLabel}</button></div>` +
    `<pre><code class="${className}">${highlighted}</code></pre></div>\n`
  );
}

function getMd() {
  if (mdInstance) return mdInstance;
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true,
    breaks: false,
  });

  md.use(footnote);
  md.use(taskLists, { enabled: true, label: true, labelAfter: true });
  md.use(mark);
  md.use(mathPlugin);

  md.core.ruler.push('callouts', calloutRule);
  md.core.ruler.push('collect_headings', headingRule);
  md.core.ruler.push('source_lines', sourceLineRule);

  const defaultImage =
    md.renderer.rules.image ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const src = token.attrGet('src');
    if (src) {
      token.attrSet('src', resolveImageSrc(src, env));
      if (!token.attrGet('loading')) token.attrSet('loading', 'lazy');
      if (!token.attrGet('decoding')) token.attrSet('decoding', 'async');
    }
    return defaultImage(tokens, idx, options, env, self);
  };

  const defaultLinkOpen =
    md.renderer.rules.link_open ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    let href = tokens[idx].attrGet('href') || '';
    if (href.startsWith('/') && !href.startsWith('//')) {
      if (typeof env.linkResolver === 'function') {
        href = env.linkResolver(href);
      } else if (env.basePath && env.basePath !== '/' && !href.startsWith(env.basePath)) {
        href = `${env.basePath}${href.slice(1)}`;
      }
      tokens[idx].attrSet('href', href);
    }
    if (/^https?:\/\//i.test(href)) {
      tokens[idx].attrSet('target', '_blank');
      tokens[idx].attrSet('rel', 'noopener noreferrer');
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  md.renderer.rules.fence = (tokens, idx, _options, env, self) => {
    const token = tokens[idx];
    const lang = token.info ? token.info.trim().split(/\s+/)[0] : '';
    return renderCodeBlock(token.content, lang, md, normalizeLang(env && env.lang), self.renderAttrs(token));
  };

  md.renderer.rules.code_block = (tokens, idx, _options, env, self) =>
    renderCodeBlock(tokens[idx].content, '', md, normalizeLang(env && env.lang), self.renderAttrs(tokens[idx]));

  md.renderer.rules.table_open = (tokens, idx, _options, _env, self) =>
    `<div class="table-wrap"><table${self.renderAttrs(tokens[idx])}>`;
  md.renderer.rules.table_close = () => '</table></div>';

  mdInstance = md;
  return md;
}

/**
 * Render markdown to HTML.
 * @param {string} source
 * @param {{assetBase?: string, imageResolver?: (src: string) => string, basePath?: string, linkResolver?: (href: string) => string, lang?: string, sourceLines?: boolean}} [options]
 */
export function renderMarkdown(source, options = {}) {
  const md = getMd();
  const env = {
    assetBase: options.assetBase || '/images/',
    imageResolver: options.imageResolver,
    basePath: options.basePath || '',
    linkResolver: options.linkResolver,
    lang: normalizeLang(options.lang),
    sourceLines: Boolean(options.sourceLines),
    headings: [],
  };
  let html = md.render(String(source || ''), env);
  // markdown-it-task-lists (v2.1.1) omits a space before `type="checkbox"`
  // when rendered with markdown-it 15; normalize the attributes.
  html = html
    .replace(/[ \t]*checked=""type="checkbox"/g, ' checked type="checkbox"')
    .replace(/(class="task-list-item-checkbox")[ \t]*type="checkbox"/g, '$1 type="checkbox"');
  return {
    html,
    headings: env.headings.filter((h) => h.level >= 2 && h.level <= 3),
    allHeadings: env.headings,
  };
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Turn markdown into a compact plain-text string (used for excerpts and search). */
export function plainText(markdown) {
  let text = String(markdown || '').replace(/\r\n?/g, '\n');
  text = text.replace(/^(?:```|~~~)[\s\S]*?(?:```|~~~)\s*$/gm, ' ');
  // Inline code and math: drop the delimiters so the words inside stay searchable.
  text = text.replace(/`[^`\n]*`/g, ' ');
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, ' $1 ');
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, ' $1 ');
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, ' $1 ');
  text = text.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*[^\s$])?)\$(?!\d)/g, '$1 $2 ');
  // TeX commands (\frac, \alpha, …) keep their names as words; braces become spaces.
  text = text.replace(/\\([a-zA-Z]+)/g, ' $1 ');
  text = text.replace(/[{}]/g, ' ');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, ' ');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/^\[\^[^\]]+\]:.*$/gm, ' ');
  text = text.replace(/\[\^[^\]]+\]/g, '');
  text = text.replace(/<[^>]+>/g, ' ');
  text = text.replace(/^[ \t]{0,3}(?:#{1,6}|>+|[-*+]\s+\[[ xX]\]|[-*+]|\d+\.)[ \t]+/gm, '');
  text = text.replace(/^[ \t]*([-*_][ \t]*){3,}$/gm, ' ');
  text = text.replace(/^\|?[ \t:|-]+\|?[ \t]*$/gm, ' ');
  text = text.replace(/[|`*_~=]+/g, '');
  text = decodeEntities(text);
  text = text.replace(/\s+/g, ' ').trim();
  // Chinese text reads better without artificial spaces between characters.
  for (let i = 0; i < 2; i += 1) {
    text = text.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1');
  }
  return text;
}

export function excerpt(markdown, maxLength = 118) {
  const text = plainText(markdown);
  if (text.length <= maxLength) return text;
  let cut = text.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  // Prefer ending an English excerpt at a word boundary.
  if (lastSpace > maxLength * 0.6) cut = cut.slice(0, lastSpace);
  cut = cut.replace(/[\s,.;:!?，。；：！？—–-]+$/u, '');
  return `${cut}…`;
}

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g;

export function textStats(markdown) {
  const text = plainText(markdown);
  const cjkCount = (text.match(CJK_RE) || []).length;
  const latinWords = (
    text.replace(CJK_RE, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []
  ).length;
  const wordCount = cjkCount + latinWords;
  const minutes = cjkCount / 300 + latinWords / 200;
  const readingTime = Math.max(1, Math.ceil(minutes || 0));
  return { wordCount, readingTime, charCount: text.length };
}

export { escapeHtml };
