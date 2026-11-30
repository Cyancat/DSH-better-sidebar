/**
 * The "open in browser" hand-off for formats a browser tab can do something
 * useful with. Shared by the file tree / search-result row menus and the
 * Markdown editor header:
 *
 * - **PDF** — the host's `HOST_OWNED_EXTS` takes .pdf away from this plugin's
 *   editor entirely, so there is no editor header to hang a button on; the row
 *   menu is the entry, and the browser's own PDF viewer does the rendering.
 * - **Markdown** — browsers have no Markdown renderer, so the new tab shows
 *   the SOURCE text (the media route answers `text/markdown; charset=utf-8`;
 *   Chromium prints it in a `<pre>`). The URL therefore appends the file name
 *   as a trailing path segment (`/sidebar/file/README.md?…`) so a reader
 *   extension can match a content-script pattern whose path ends in `.md`:
 *   Chrome match patterns cannot express "the `path` query parameter ends in
 *   `.md`". Without such an extension the tab still shows source; the sidebar's
 *   rendered preview stays the reading surface, and the row menu and the
 *   editor header both hand the file to the browser (find / print / translate
 *   / a reader extension).
 *
 * The panel is Web-only: `canOpenInBrowser()` (desktop-env.ts) gates every
 * caller, because a desktop shell cannot hand a `dsh-app://` popup to the
 * system browser and has no cookie-bearing public URL to give it either.
 *
 * Kept as pure helpers (no React, no component state) so every surface shares
 * one definition of "openable", one URL builder, and one popup call — instead
 * of drifting copies.
 */
import { mediaUrl, type SessionScope } from './api.ts'
import { baseName, extOf } from './paths.ts'

/** Types whose URL needs the file name: only Markdown has to satisfy a
 *  path-suffix content-script pattern (PDF is matched natively). */
const MARKDOWN_EXTS: ReadonlySet<string> = new Set(['md', 'markdown'])

/** Types with a row-menu entry: browsers render PDF natively and print
 *  Markdown source as text (never a rendered page), with the file name in the
 *  URL so a reader extension can match it. */
export const BROWSER_OPENABLE_EXTS: ReadonlySet<string> = new Set(['pdf', ...MARKDOWN_EXTS])

/** Case-insensitive, dot-safe extension check. */
export function isBrowserOpenablePath(path: string): boolean {
  return BROWSER_OPENABLE_EXTS.has(extOf(path))
}

/**
 * Authenticated inline media URL for a real browser tab (never a download:
 *  the browser's own PDF viewer / its inline text rendering is the point).
 *
 * Markdown gets its base name appended to the PATHNAME — never a hand-built
 * origin, because `mediaUrl()` already resolved the reverse-proxy prefix and
 * the media route answers `p` and `p/<anything>` while reading only the query
 * (`sessionId` / `path` / `cwd`). The segment is decoration for reader
 * extensions; the response is byte-identical with or without it.
 */
export function browserOpenUrl(scope: SessionScope, path: string): string {
  const url = mediaUrl(scope, path)
  // PDF keeps the bare media URL: the browser's native viewer needs no suffix.
  if (!MARKDOWN_EXTS.has(extOf(path))) return url
  const name = baseName(path)
  // Defensive: a path with no last segment cannot produce a `.md` suffix.
  if (name === '') return url
  const named = new URL(url)
  named.pathname = `${named.pathname.replace(/\/$/, '')}/${encodeURIComponent(name)}`
  return named.href
}

/**
 * Open a real browser tab. `window.open` reports a popup-blocked refusal as
 * `null`, but `noopener` makes a successful open return `null` too, so the
 * return value cannot distinguish them — a known limitation shared with the
 * editor header's button; false only means the call itself threw.
 * @returns false when the caller should report the failure.
 */
export function openBrowserTab(url: string): boolean {
  try {
    window.open(url, '_blank', 'noopener')
    return true
  } catch {
    return false
  }
}
