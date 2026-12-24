import { renderMarkdown } from '@daily/core/markdown';

const ASSET_PREFIX = 'daily-asset://content';

export function resolvePreviewImage(src: string): string {
  if (!src) return src;
  if (src.startsWith('/images/')) {
    const encoded = src
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${ASSET_PREFIX}${encoded}`;
  }
  return src;
}

export function renderPreviewMarkdown(markdown: string, lang = 'en'): string {
  // sourceLines adds data-source-line / data-source-end-line to block elements so
  // double-clicking the preview can jump to the matching Markdown source.
  return renderMarkdown(markdown, { imageResolver: resolvePreviewImage, lang, sourceLines: true }).html;
}
