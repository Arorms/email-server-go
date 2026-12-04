/*
 * Outlook-style forced dark mode for received HTML email.
 *
 * The transform runs on the throwaway Document produced by DOMParser, before it is copied into
 * the reader's shadow root. It remaps colors by role (text / surface / border), leaves images,
 * media and gradient backgrounds untouched, and marks changed elements with data-ogsc /
 * data-ogsb so senders can take over with `[data-ogsc]` / `[data-ogsb]` selectors.
 *
 * Everything here is DOM-only and side-effect free unless a Document is passed in.
 */

export type ColorRole = 'text' | 'surface' | 'border'

export interface RgbaColor {
  r: number
  g: number
  b: number
  a: number
}

export type SenderColorScheme = 'unspecified' | 'light-only' | 'dark-aware'

export type DarkModePolicy = 'preserve-light' | 'honor-sender-dark' | 'force-dark'

export interface DarkModePolicyInput {
  appTheme: 'light' | 'dark'
  systemPrefersDark: boolean
  senderScheme: SenderColorScheme
}

export interface DarkModeReport {
  textRemapped: number
  surfacesRemapped: number
  bordersRemapped: number
  protectedElements: number
  bodyColorRemapped: boolean
  bodyBackgroundRemapped: boolean
  bodyHasBackgroundImage: boolean
}

export interface StyleDeclaration {
  property: string
  value: string
  important: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Color parsing
 * ----------------------------------------------------------------------------------------------- */

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  silver: '#c0c0c0',
  gray: '#808080',
  grey: '#808080',
  white: '#ffffff',
  maroon: '#800000',
  red: '#ff0000',
  purple: '#800080',
  fuchsia: '#ff00ff',
  magenta: '#ff00ff',
  green: '#008000',
  lime: '#00ff00',
  olive: '#808000',
  yellow: '#ffff00',
  navy: '#000080',
  blue: '#0000ff',
  teal: '#008080',
  aqua: '#00ffff',
  cyan: '#00ffff',
  orange: '#ffa500',
  whitesmoke: '#f5f5f5',
  ghostwhite: '#f8f8ff',
  gainsboro: '#dcdcdc',
  lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3',
  darkgray: '#a9a9a9',
  darkgrey: '#a9a9a9',
  dimgray: '#696969',
  dimgrey: '#696969',
  slategray: '#708090',
  slategrey: '#708090',
}

const colorCache = new Map<string, RgbaColor | null>()
let canvasContext: CanvasRenderingContext2D | null | undefined

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function hexPart(value: number): string {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, '0')
}

function parseHex(value: string): RgbaColor | null {
  const hex = value.slice(1)
  if (!/^[0-9a-f]+$/i.test(hex)) return null

  let r: number
  let g: number
  let b: number
  let a = 1

  if (hex.length === 3 || hex.length === 4) {
    r = Number.parseInt(hex.charAt(0) + hex.charAt(0), 16)
    g = Number.parseInt(hex.charAt(1) + hex.charAt(1), 16)
    b = Number.parseInt(hex.charAt(2) + hex.charAt(2), 16)
    if (hex.length === 4) a = Number.parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255
  } else if (hex.length === 6 || hex.length === 8) {
    r = Number.parseInt(hex.slice(0, 2), 16)
    g = Number.parseInt(hex.slice(2, 4), 16)
    b = Number.parseInt(hex.slice(4, 6), 16)
    if (hex.length === 8) a = Number.parseInt(hex.slice(6, 8), 16) / 255
  } else {
    return null
  }

  return { r, g, b, a }
}

function splitColorArgs(body: string): { parts: string[]; alpha?: string } | null {
  let alpha: string | undefined
  let head = body.trim()
  const slash = head.indexOf('/')
  if (slash !== -1) {
    alpha = head.slice(slash + 1).trim()
    head = head.slice(0, slash).trim()
  }

  const parts = head.includes(',')
    ? head.split(',').map((part) => part.trim())
    : head.split(/\s+/).filter(Boolean)

  if (alpha === undefined && parts.length === 4) {
    alpha = parts.pop()
  }
  if (parts.length !== 3) return null
  return { parts, alpha }
}

function parseRgbChannel(token: string): number | null {
  const text = token.trim()
  const value = text.endsWith('%')
    ? (Number.parseFloat(text) / 100) * 255
    : Number.parseFloat(text)
  return Number.isFinite(value) ? clamp(value, 0, 255) : null
}

function parseAlphaToken(token: string | undefined): number | null {
  if (token === undefined) return 1
  const text = token.trim()
  const value = text.endsWith('%') ? Number.parseFloat(text) / 100 : Number.parseFloat(text)
  return Number.isFinite(value) ? clamp(value, 0, 1) : null
}

function parseHue(token: string): number | null {
  const match = token.trim().toLowerCase().match(/^(-?\d*\.?\d+)(deg|grad|rad|turn)?$/)
  if (!match) return null
  const value = Number.parseFloat(match[1] ?? '')
  if (!Number.isFinite(value)) return null
  const unit = match[2] ?? 'deg'
  let degrees =
    unit === 'deg'
      ? value
      : unit === 'grad'
        ? value * 0.9
        : unit === 'rad'
          ? (value * 180) / Math.PI
          : value * 360
  degrees %= 360
  if (degrees < 0) degrees += 360
  return degrees
}

function parseFraction(token: string): number | null {
  const text = token.trim()
  const value = text.endsWith('%')
    ? Number.parseFloat(text) / 100
    : (() => {
        const number = Number.parseFloat(text)
        return number <= 1 ? number : number / 100
      })()
  return Number.isFinite(value) ? clamp(value, 0, 1) : null
}

function parseRawCssColor(input: string): RgbaColor | null {
  const value = input.trim().toLowerCase()
  if (!value) return null
  if (value === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }

  const named = NAMED_COLORS[value]
  if (named !== undefined) return parseHex(named)
  if (value.startsWith('#')) return parseHex(value)

  const match = value.match(/^(rgba?|hsla?)\((.*)\)$/)
  if (!match) return null

  const functionName = match[1] ?? ''
  const args = splitColorArgs(match[2] ?? '')
  if (!args) return null
  const alpha = parseAlphaToken(args.alpha)
  if (alpha === null) return null

  const [first, second, third] = args.parts
  if (first === undefined || second === undefined || third === undefined) return null

  if (functionName === 'rgb' || functionName === 'rgba') {
    const r = parseRgbChannel(first)
    const g = parseRgbChannel(second)
    const b = parseRgbChannel(third)
    if (r === null || g === null || b === null) return null
    return { r, g, b, a: alpha }
  }

  const h = parseHue(first)
  const s = parseFraction(second)
  const l = parseFraction(third)
  if (h === null || s === null || l === null) return null
  return hslToRgb(h, s, l, alpha)
}

function getCanvasContext(): CanvasRenderingContext2D | null {
  if (canvasContext !== undefined) return canvasContext
  if (typeof document === 'undefined') {
    canvasContext = null
    return null
  }
  canvasContext = document.createElement('canvas').getContext('2d')
  return canvasContext
}

function normalizeViaCanvas(value: string): RgbaColor | null {
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports('color', value)) {
    return null
  }
  const context = getCanvasContext()
  if (!context) return null

  context.fillStyle = '#010203'
  context.fillStyle = value
  const normalized = context.fillStyle
  if (typeof normalized !== 'string' || normalized.toLowerCase() === '#010203') return null
  return parseRawCssColor(normalized)
}

const NAMED_COLOR_INPUT = /^[a-z]+$/
// Canvas resolves `currentcolor` to black, which would turn inherited colors into a fixed value.
const NON_COLOR_KEYWORDS = new Set([
  'currentcolor',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'none',
  'auto',
])

export function parseCssColor(input: string): RgbaColor | null {
  const key = input.trim().toLowerCase()
  if (!key) return null
  if (colorCache.has(key)) return colorCache.get(key) ?? null

  // The Canvas fallback exists only for the long tail of named colors. Resolving modern color
  // functions through it would rewrite values (oklch(), color-mix(), ...) this transform leaves
  // untouched.
  const parsed =
    parseRawCssColor(key) ??
    (NAMED_COLOR_INPUT.test(key) && !NON_COLOR_KEYWORDS.has(key) ? normalizeViaCanvas(key) : null)
  colorCache.set(key, parsed)
  return parsed
}

function formatAlpha(alpha: number): string {
  return String(Math.round(clamp(alpha, 0, 1) * 1000) / 1000)
}

export function formatCssColor(color: RgbaColor): string {
  const r = Math.round(clamp(color.r, 0, 255))
  const g = Math.round(clamp(color.g, 0, 255))
  const b = Math.round(clamp(color.b, 0, 255))
  if (color.a >= 1) return `rgb(${r}, ${g}, ${b})`
  return `rgba(${r}, ${g}, ${b}, ${formatAlpha(color.a)})`
}

export function formatHexColor(color: RgbaColor): string {
  return `#${hexPart(color.r)}${hexPart(color.g)}${hexPart(color.b)}`
}

export function relativeLuminance(color: RgbaColor): number {
  const channel = (value: number) => {
    const c = clamp(value, 0, 255) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

export function rgbToHsl(color: RgbaColor): { h: number; s: number; l: number } {
  const r = clamp(color.r, 0, 255) / 255
  const g = clamp(color.g, 0, 255) / 255
  const b = clamp(color.b, 0, 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const delta = max - min

  if (delta === 0) return { h: 0, s: 0, l }

  const s = delta / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === r) {
    h = ((g - b) / delta) % 6
  } else if (max === g) {
    h = (b - r) / delta + 2
  } else {
    h = (r - g) / delta + 4
  }
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}

export function hslToRgb(h: number, s: number, l: number, a: number): RgbaColor {
  const hue = ((h % 360) + 360) % 360
  const saturation = clamp(s, 0, 1)
  const lightness = clamp(l, 0, 1)
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = lightness - c / 2

  let r = 0
  let g = 0
  let b = 0
  if (hue < 60) {
    r = c
    g = x
  } else if (hue < 120) {
    r = x
    g = c
  } else if (hue < 180) {
    g = c
    b = x
  } else if (hue < 240) {
    g = x
    b = c
  } else if (hue < 300) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }

  return {
    r: (r + m) * 255,
    g: (g + m) * 255,
    b: (b + m) * 255,
    a: clamp(a, 0, 1),
  }
}

/* -------------------------------------------------------------------------------------------------
 * Color mapping
 * ----------------------------------------------------------------------------------------------- */

const TEXT_KNOWN: Record<string, string> = {
  '#000000': '#f5f5f7',
  '#111111': '#f5f5f7',
  '#1d1d1f': '#f5f5f7',
  '#333333': '#e5e5ea',
  '#4d4d4d': '#d1d1d6',
  '#666666': '#c7c7cc',
  '#6e6e73': '#98989d',
  '#86868b': '#98989d',
  '#0047ff': '#6cb6ff',
  '#0066cc': '#6cb6ff',
  '#dc2626': '#f87171',
  '#15803d': '#4ade80',
  '#b45309': '#fbbf24',
}

const SURFACE_KNOWN: Record<string, string> = {
  '#ffffff': '#1c1c1e',
  '#fefefe': '#1c1c1e',
  '#fafafa': '#18181a',
  '#f5f5f7': '#161618',
  '#f2f2f7': '#18181a',
  '#f0f0f0': '#171719',
  '#eeeeee': '#171719',
  '#e8e8ed': '#2c2c2e',
  '#e5e5e5': '#28282a',
}

const BORDER_KNOWN: Record<string, string> = {
  '#e8e8ed': '#2c2c2e',
  '#e5e5e5': '#2c2c2e',
  '#dddddd': '#2c2c2e',
  '#cccccc': '#3a3a3c',
}

const TEXT_DARK_MAX_LUMINANCE = 0.3
const SURFACE_LIGHT_MIN_LUMINANCE = 0.15
const BORDER_LIGHT_MIN_LUMINANCE = 0.4
const SURFACE_MIN_ALPHA = 0.85

export function mapColorForDarkMode(color: RgbaColor, role: ColorRole): RgbaColor | null {
  if (color.a === 0) return null
  // Translucent surfaces depend on the composited backdrop; mapping them in isolation is wrong.
  if (role === 'surface' && color.a < SURFACE_MIN_ALPHA) return null

  const key = formatHexColor(color)
  const known = role === 'text' ? TEXT_KNOWN[key] : role === 'surface' ? SURFACE_KNOWN[key] : BORDER_KNOWN[key]
  if (known !== undefined) {
    const parsed = parseRawCssColor(known)
    return parsed ? { ...parsed, a: color.a } : null
  }

  const luminance = relativeLuminance(color)
  const { h, s, l } = rgbToHsl(color)

  if (role === 'text') {
    if (luminance >= TEXT_DARK_MAX_LUMINANCE) return null
    const targetL = clamp(0.95 - 0.3 * l, 0.7, 0.96)
    const targetS = Math.min(s, 0.85)
    return hslToRgb(h, targetS, targetL, color.a)
  }

  if (role === 'surface') {
    if (luminance < SURFACE_LIGHT_MIN_LUMINANCE) return null
    const targetL = clamp(0.015 + 0.105 * l * l, 0.03, 0.13)
    const targetS = Math.min(s * 0.75, 0.5)
    return hslToRgb(h, targetS, targetL, color.a)
  }

  if (luminance < BORDER_LIGHT_MIN_LUMINANCE) return null
  const targetS = Math.min(s * 0.5, 0.35)
  return hslToRgb(h, targetS, 0.18, color.a)
}

/* -------------------------------------------------------------------------------------------------
 * Style declarations
 * ----------------------------------------------------------------------------------------------- */

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = []
  let start = 0
  let depth = 0
  let quote: '"' | "'" | null = null

  for (let i = 0; i < input.length; i++) {
    const ch = input.charAt(i)
    if (quote) {
      if (ch === '\\') {
        i++
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') {
      depth++
      continue
    }
    if (ch === ')') {
      if (depth > 0) depth--
      continue
    }
    if (ch === delimiter && depth === 0) {
      parts.push(input.slice(start, i))
      start = i + 1
    }
  }
  parts.push(input.slice(start))
  return parts
}

function indexOfTopLevel(input: string, target: string): number {
  let depth = 0
  let quote: '"' | "'" | null = null

  for (let i = 0; i < input.length; i++) {
    const ch = input.charAt(i)
    if (quote) {
      if (ch === '\\') {
        i++
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') {
      depth++
      continue
    }
    if (ch === ')') {
      if (depth > 0) depth--
      continue
    }
    if (ch === target && depth === 0) return i
  }
  return -1
}

export function parseStyleDeclarations(style: string): StyleDeclaration[] {
  const declarations: StyleDeclaration[] = []

  for (const raw of splitTopLevel(style, ';')) {
    const segment = raw.trim()
    if (!segment) continue

    const colon = indexOfTopLevel(segment, ':')
    if (colon === -1) continue

    const property = segment.slice(0, colon).trim()
    if (!property) continue

    let value = segment.slice(colon + 1).trim()
    const important = /!\s*important\s*$/i.test(value)
    if (important) value = value.replace(/!\s*important\s*$/i, '').trim()
    declarations.push({ property, value, important })
  }

  return declarations
}

export function serializeStyleDeclarations(declarations: StyleDeclaration[]): string {
  return declarations
    .map((declaration) => {
      const suffix = declaration.important ? ' !important' : ''
      return `${declaration.property}: ${declaration.value}${suffix}`
    })
    .join('; ')
}

const IMAGE_FUNCTION = /(?:url|image-set|cross-fade|element|paint)\(|[a-z-]*gradient\(/i

export function containsImageOrGradient(value: string): boolean {
  return IMAGE_FUNCTION.test(value)
}

function forEachTopLevelToken(value: string, visit: (token: string) => void): void {
  let token = ''
  let depth = 0
  let quote: '"' | "'" | null = null

  const flush = () => {
    if (!token) return
    visit(token)
    token = ''
  }

  for (let i = 0; i < value.length; i++) {
    const ch = value.charAt(i)
    if (quote) {
      token += ch
      if (ch === '\\') {
        if (i + 1 < value.length) {
          token += value.charAt(i + 1)
          i++
        }
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      token += ch
      continue
    }
    if (ch === '(') {
      depth++
      token += ch
      continue
    }
    if (ch === ')') {
      if (depth > 0) depth--
      token += ch
      continue
    }
    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === ',' || ch === '/')) {
      flush()
      continue
    }
    token += ch
  }

  flush()
}

function sameColor(left: RgbaColor, right: RgbaColor): boolean {
  return (
    Math.round(left.r) === Math.round(right.r) &&
    Math.round(left.g) === Math.round(right.g) &&
    Math.round(left.b) === Math.round(right.b) &&
    Math.abs(left.a - right.a) < 0.001
  )
}

function mapToken(token: string, role: ColorRole): string | null {
  const color = parseCssColor(token)
  if (!color) return null
  const mapped = mapColorForDarkMode(color, role)
  if (!mapped || sameColor(color, mapped)) return null
  return formatCssColor(mapped)
}

export function mapCssValueColors(
  value: string,
  role: ColorRole,
): { value: string; changed: boolean; hasImage: boolean } {
  if (containsImageOrGradient(value)) return { value, changed: false, hasImage: true }

  let result = ''
  let token = ''
  let depth = 0
  let quote: '"' | "'" | null = null
  let changed = false

  const flush = () => {
    if (!token) return
    const mapped = mapToken(token, role)
    if (mapped !== null) {
      result += mapped
      changed = true
    } else {
      result += token
    }
    token = ''
  }

  for (let i = 0; i < value.length; i++) {
    const ch = value.charAt(i)
    if (quote) {
      token += ch
      if (ch === '\\') {
        if (i + 1 < value.length) {
          token += value.charAt(i + 1)
          i++
        }
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      token += ch
      continue
    }
    if (ch === '(') {
      depth++
      token += ch
      continue
    }
    if (ch === ')') {
      if (depth > 0) depth--
      token += ch
      continue
    }
    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === ',' || ch === '/')) {
      flush()
      result += ch
      continue
    }
    token += ch
  }

  flush()
  return { value: result, changed, hasImage: false }
}

/* -------------------------------------------------------------------------------------------------
 * Sender scheme detection and policy
 * ----------------------------------------------------------------------------------------------- */

function hasLightOnly(value: string): boolean {
  return /(?:^|[\s,;])only\s+light(?:$|[\s,;])|(?:^|[\s,;])light\s+only(?:$|[\s,;])/.test(value)
}

function hasDarkToken(value: string): boolean {
  return /(?:^|[\s,;])dark(?:$|[\s,;])/.test(value)
}

function hasLightToken(value: string): boolean {
  return /(?:^|[\s,;])light(?:$|[\s,;])/.test(value)
}

export function detectSenderColorScheme(doc: Document): SenderColorScheme {
  let explicitLightOnly = false
  let sawDark = false
  let sawLight = false

  const consider = (value: string) => {
    const normalized = value.trim().toLowerCase()
    if (!normalized) return
    if (hasLightOnly(normalized)) explicitLightOnly = true
    if (hasDarkToken(normalized)) sawDark = true
    if (hasLightToken(normalized)) sawLight = true
  }

  for (const meta of Array.from(doc.querySelectorAll('meta[name]'))) {
    const name = meta.getAttribute('name')?.trim().toLowerCase()
    if (name === 'color-scheme' || name === 'supported-color-schemes') {
      consider(meta.getAttribute('content') ?? '')
    }
  }

  for (const element of [doc.documentElement, doc.body]) {
    if (!element) continue
    const style = element.getAttribute('style')
    if (!style) continue
    for (const declaration of parseStyleDeclarations(style)) {
      if (declaration.property.trim().toLowerCase() === 'color-scheme') {
        consider(declaration.value)
      }
    }
  }

  for (const styleElement of Array.from(doc.querySelectorAll('style'))) {
    const css = styleElement.textContent ?? ''
    if (/@media[^{]*prefers-color-scheme\s*:\s*dark/i.test(css)) sawDark = true
    const pattern = /color-scheme\s*:\s*([^;}]+)/gi
    let match: RegExpExecArray | null
    while ((match = pattern.exec(css)) !== null) {
      consider(match[1] ?? '')
    }
  }

  if (explicitLightOnly) return 'light-only'
  if (sawDark) return 'dark-aware'
  if (sawLight) return 'light-only'
  return 'unspecified'
}

export function resolveDarkModePolicy(input: DarkModePolicyInput): DarkModePolicy {
  if (input.appTheme === 'light') return 'preserve-light'
  if (input.senderScheme === 'light-only') return 'preserve-light'
  if (input.senderScheme === 'dark-aware' && input.systemPrefersDark) return 'honor-sender-dark'
  return 'force-dark'
}

/* -------------------------------------------------------------------------------------------------
 * DOM transform
 * ----------------------------------------------------------------------------------------------- */

const SKIP_TAGS = new Set([
  'img',
  'picture',
  'source',
  'video',
  'audio',
  'canvas',
  'svg',
  'iframe',
  'object',
  'embed',
  'map',
  'area',
  'style',
  'script',
  'link',
  'meta',
  'head',
  'title',
  'template',
  'noscript',
])

const TEXT_PROPERTIES = new Set(['color', '-webkit-text-fill-color', 'text-decoration-color'])

const BORDER_PROPERTIES = new Set([
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline',
  'outline-color',
  'column-rule-color',
])

interface SurfaceContext {
  protected: boolean
}

const PROTECTED: SurfaceContext = { protected: true }
const UNPROTECTED: SurfaceContext = { protected: false }

function roleForProperty(property: string): ColorRole | null {
  const normalized = property.trim().toLowerCase()
  if (TEXT_PROPERTIES.has(normalized)) return 'text'
  if (normalized === 'background-color' || normalized === 'background') return 'surface'
  if (BORDER_PROPERTIES.has(normalized)) return 'border'
  return null
}

function isImageBackgroundDeclaration(declaration: StyleDeclaration): boolean {
  const property = declaration.property.trim().toLowerCase()
  return (
    (property === 'background' || property === 'background-image') &&
    containsImageOrGradient(declaration.value)
  )
}

function declaresOpaqueSurface(declaration: StyleDeclaration): boolean {
  const property = declaration.property.trim().toLowerCase()

  if (property === 'background-color') {
    const color = parseCssColor(declaration.value)
    return color !== null && color.a >= SURFACE_MIN_ALPHA
  }

  if (property === 'background') {
    if (containsImageOrGradient(declaration.value)) return false
    let found = false
    forEachTopLevelToken(declaration.value, (token) => {
      if (found) return
      const color = parseCssColor(token)
      if (color !== null && color.a >= SURFACE_MIN_ALPHA) found = true
    })
    return found
  }

  return false
}

function hasImageBackground(element: Element, declarations: StyleDeclaration[]): boolean {
  if (element.hasAttribute('background')) return true
  return declarations.some(isImageBackgroundDeclaration)
}

function addMarker(element: Element, kind: 'text' | 'surface'): void {
  const name = kind === 'text' ? 'data-ogsc' : 'data-ogsb'
  if (!element.hasAttribute(name)) element.setAttribute(name, '')
}

function mapAttribute(el: Element, name: string, role: ColorRole): RgbaColor | null {
  const raw = el.getAttribute(name)
  if (!raw) return null
  const color = parseCssColor(raw)
  if (!color || color.a < 1) return null
  const mapped = mapColorForDarkMode(color, role)
  if (!mapped || sameColor(color, mapped)) return null
  el.setAttribute(name, formatHexColor(mapped))
  return mapped
}

export function transformDocumentForDarkMode(doc: Document): DarkModeReport {
  const report: DarkModeReport = {
    textRemapped: 0,
    surfacesRemapped: 0,
    bordersRemapped: 0,
    protectedElements: 0,
    bodyColorRemapped: false,
    bodyBackgroundRemapped: false,
    bodyHasBackgroundImage: false,
  }

  const body = doc.body
  if (!body) return report

  const bodyStyle = body.getAttribute('style') ?? ''
  const bodyDeclarations = parseStyleDeclarations(bodyStyle)
  report.bodyHasBackgroundImage =
    body.hasAttribute('background') || bodyDeclarations.some(isImageBackgroundDeclaration)

  visit(body, UNPROTECTED)
  return report

  function visit(element: Element, inherited: SurfaceContext): void {
    const tag = element.tagName.toLowerCase()
    if (SKIP_TAGS.has(tag)) return

    const styleAttribute = element.getAttribute('style') ?? ''
    const declarations = parseStyleDeclarations(styleAttribute)
    const imageBackground = hasImageBackground(element, declarations)
    const ownsSurface = !imageBackground && (
      element.hasAttribute('bgcolor') || declarations.some(declaresOpaqueSurface)
    )
    const context = imageBackground ? PROTECTED : ownsSurface ? UNPROTECTED : inherited

    if (imageBackground) report.protectedElements++

    let changedText = false
    let changedSurface = false
    let changedBorder = false

    for (const declaration of declarations) {
      if (isImageBackgroundDeclaration(declaration)) continue

      const role = roleForProperty(declaration.property)
      if (!role) continue
      if (role === 'text' && context.protected) continue

      const result = mapCssValueColors(declaration.value, role)
      if (!result.changed) continue

      declaration.value = result.value
      if (role === 'text') {
        changedText = true
        report.textRemapped++
      } else if (role === 'surface') {
        changedSurface = true
        report.surfacesRemapped++
      } else {
        changedBorder = true
        report.bordersRemapped++
      }
    }

    if (changedText || changedSurface || changedBorder) {
      element.setAttribute('style', serializeStyleDeclarations(declarations))
    }

    if (element.hasAttribute('bgcolor') && !imageBackground) {
      if (mapAttribute(element, 'bgcolor', 'surface')) {
        changedSurface = true
        report.surfacesRemapped++
      }
    }
    if (element.hasAttribute('bordercolor')) {
      if (mapAttribute(element, 'bordercolor', 'border')) {
        changedBorder = true
        report.bordersRemapped++
      }
    }
    if (element.hasAttribute('color') && !context.protected) {
      if (mapAttribute(element, 'color', 'text')) {
        changedText = true
        report.textRemapped++
      }
    }

    if (element === body) {
      if (body.hasAttribute('text') && !context.protected) {
        if (mapAttribute(body, 'text', 'text')) {
          changedText = true
          report.textRemapped++
        }
      }
      // Link colors are body-level presentation attributes too, but they do not make the body
      // itself a "text remapped" element.
      mapAttribute(body, 'link', 'text')
      mapAttribute(body, 'vlink', 'text')
      mapAttribute(body, 'alink', 'text')
    }

    if (changedText) addMarker(element, 'text')
    if (changedSurface || changedBorder) addMarker(element, 'surface')

    if (element === body) {
      report.bodyColorRemapped = changedText
      report.bodyBackgroundRemapped = changedSurface
    }

    for (const child of Array.from(element.children)) visit(child, context)
  }
}

export function buildOverrideStylesheet(report: DarkModeReport): string {
  const rules: string[] = []

  if (!report.bodyBackgroundRemapped && !report.bodyHasBackgroundImage) {
    rules.push('body { background-color: var(--card); }')
  }
  if (!report.bodyColorRemapped && !report.bodyHasBackgroundImage) {
    rules.push('body { color: var(--card-foreground); }')
  }

  rules.push('a[href]:not([data-ogsc]) { color: #6cb6ff; }')
  rules.push(':where(hr) { border-color: var(--border); }')
  rules.push(':where(input, select, textarea, button) { color-scheme: dark; }')

  return rules.join('\n')
}
