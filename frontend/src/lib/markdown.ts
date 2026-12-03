import type { Element, ElementContent, Root } from 'hast'
import rehypeStringify from 'rehype-stringify'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

/*
 * One Markdown pipeline for both the compose preview and the sent message: the preview renders
 * the exact HTML produced here, so what the sender sees is what the recipient gets.
 *
 * Raw HTML in the Markdown is dropped (remark-rehype's default) and link/image URLs are
 * allowlisted. That is what makes the generated HTML safe to inject into the preview.
 */

const FONT_STACK =
  '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif'
const MONO_STACK =
  'ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace'

const BASE_STYLE =
  `font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#1d1d1f;` +
  'word-break:break-word;overflow-wrap:anywhere'

const CODE_BLOCK_STYLE = `font-family:${MONO_STACK};font-size:12.5px;line-height:1.55;background:transparent;padding:0;border-radius:0`

const ELEMENT_STYLES: Record<string, string> = {
  p: 'margin:0 0 12px',
  h1: 'margin:0 0 12px;font-size:24px;line-height:1.3;font-weight:600',
  h2: 'margin:0 0 10px;font-size:20px;line-height:1.35;font-weight:600',
  h3: 'margin:0 0 8px;font-size:17px;line-height:1.4;font-weight:600',
  h4: 'margin:0 0 8px;font-size:15px;line-height:1.4;font-weight:600',
  h5: 'margin:0 0 8px;font-size:14px;line-height:1.4;font-weight:600',
  h6: 'margin:0 0 8px;font-size:14px;line-height:1.4;font-weight:600;color:#6e6e73',
  a: 'color:#0047ff;text-decoration:underline',
  ul: 'margin:0 0 12px;padding-left:22px;list-style-type:disc',
  ol: 'margin:0 0 12px;padding-left:22px;list-style-type:decimal',
  li: 'margin:0 0 4px',
  blockquote:
    'margin:0 0 12px;padding:0 0 0 12px;border-left:3px solid #e8e8ed;color:#6e6e73',
  pre: `margin:0 0 12px;padding:12px;background:#f5f5f7;border-radius:8px;overflow-x:auto;font-family:${MONO_STACK};font-size:12.5px;line-height:1.55`,
  code: `font-family:${MONO_STACK};font-size:12.5px;background:#f5f5f7;border-radius:4px;padding:1px 4px`,
  hr: 'margin:16px 0;border:0;border-top:1px solid #e8e8ed',
  table: 'margin:0 0 12px;border-collapse:collapse;width:100%;font-size:13px',
  th: 'border:1px solid #e8e8ed;padding:6px 8px;background:#f5f5f7;text-align:left',
  td: 'border:1px solid #e8e8ed;padding:6px 8px',
  img: 'max-width:100%;height:auto',
  del: 'text-decoration:line-through',
}

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const IMAGE_PROTOCOLS = new Set(['http:', 'https:'])

function sanitizeUrl(value: string, protocols: Set<string>): string | null {
  const trimmed = value.trim()
  // Relative URLs cannot resolve in an email client; only absolute URLs are useful here.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null
  try {
    const url = new URL(trimmed)
    return protocols.has(url.protocol.toLowerCase()) ? trimmed : null
  } catch {
    return null
  }
}

function styleOf(properties: Element['properties']): string | null {
  const style = properties?.style
  return typeof style === 'string' ? style : null
}

function visit(node: ElementContent, parent?: Element) {
  if (node.type !== 'element') return

  const tag = node.tagName
  const style =
    tag === 'code' && parent?.tagName === 'pre' ? CODE_BLOCK_STYLE : ELEMENT_STYLES[tag]
  if (style) {
    const existing = styleOf(node.properties)
    node.properties = { ...node.properties, style: existing ? `${style};${existing}` : style }
  }

  if (tag === 'a') {
    const href = node.properties?.href
    const safe = typeof href === 'string' ? sanitizeUrl(href, LINK_PROTOCOLS) : null
    if (safe) {
      node.properties = {
        ...node.properties,
        href: safe,
        target: '_blank',
        rel: ['noopener', 'noreferrer'],
      }
    } else if (node.properties) {
      delete node.properties.href
    }
  }

  if (tag === 'img') {
    const src = node.properties?.src
    const safe = typeof src === 'string' ? sanitizeUrl(src, IMAGE_PROTOCOLS) : null
    if (safe) {
      node.properties = { ...node.properties, src: safe }
    } else if (node.properties) {
      delete node.properties.src
    }
  }

  for (const child of node.children) visit(child, node)
}

function rehypeEmail() {
  return (tree: Root) => {
    const wrapper: Element = {
      type: 'element',
      tagName: 'div',
      properties: { style: BASE_STYLE },
      children: tree.children as ElementContent[],
    }
    tree.children = [wrapper]
    for (const child of wrapper.children) visit(child, wrapper)
  }
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeEmail)
  .use(rehypeStringify)

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'BLOCKQUOTE',
  'PRE',
  'TABLE',
  'HR',
  'FIGURE',
])

/** Plain-text alternative derived from the generated HTML, not from the Markdown source. */
export function htmlToPlainText(html: string): string {
  if (typeof DOMParser === 'undefined') {
    return html
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  const doc = new DOMParser().parseFromString(html, 'text/html')
  const parts: string[] = []

  const pushNewline = () => {
    if (parts.length === 0) return
    const last = parts[parts.length - 1]
    // Keep block prefixes attached to the content that follows them (e.g. "> quote").
    if (last.endsWith('\n') || /^(?:> |- |\d+\. )$/.test(last)) return
    parts.push('\n')
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      // Rehype pretty-prints the HTML; collapse its indentation so it does not become newlines.
      const text = (node.textContent ?? '').replace(/\s+/g, ' ')
      const last = parts[parts.length - 1]
      // Drop the indentation between a block prefix and its first child (">   quote").
      if (!text.trim() && last && /^(?:> |- |\d+\. )$/.test(last)) return
      parts.push(text)
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return

    const element = node as HTMLElement
    const tag = element.tagName

    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'HEAD' || tag === 'TITLE') return
    if (tag === 'BR') {
      parts.push('\n')
      return
    }
    if (tag === 'IMG') {
      const alt = element.getAttribute('alt')
      if (alt) parts.push(alt)
      return
    }
    if (tag === 'A') {
      const text = element.textContent ?? ''
      const href = element.getAttribute('href') ?? ''
      parts.push(text)
      if (href && href !== text && !href.startsWith('mailto:')) parts.push(` (${href})`)
      return
    }

    const block = BLOCK_TAGS.has(tag)
    if (block) pushNewline()

    if (tag === 'LI') {
      const parent = element.parentElement
      if (parent?.tagName === 'OL') {
        const index = Array.from(parent.children)
          .filter((child) => child.tagName === 'LI')
          .indexOf(element)
        parts.push(`${index + 1}. `)
      } else {
        parts.push('- ')
      }
    }
    if (tag === 'BLOCKQUOTE') parts.push('> ')

    if (tag === 'PRE') {
      parts.push(element.textContent ?? '')
      parts.push('\n')
      return
    }

    if (tag === 'TD' || tag === 'TH') {
      for (const child of Array.from(element.childNodes)) walk(child)
      parts.push(' | ')
      return
    }

    for (const child of Array.from(element.childNodes)) walk(child)

    if (block || tag === 'LI' || tag === 'TR') parts.push('\n')
  }

  walk(doc.body)

  return parts
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ \| (?=\n|$)/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export interface EmailContent {
  html: string
  text: string
}

/** The exact HTML the preview renders and the send request submits. */
export function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return ''
  try {
    return String(processor.processSync(markdown))
  } catch {
    // Markdown parsing should not block sending; fall back to escaped text.
    return `<div style="${BASE_STYLE}">${escapeHtml(markdown).replace(/\n/g, '<br>')}</div>`
  }
}

export function markdownToEmail(markdown: string): EmailContent {
  const html = markdownToHtml(markdown)
  return { html, text: html ? htmlToPlainText(html) : '' }
}
