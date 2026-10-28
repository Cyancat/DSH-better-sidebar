/**
 * The file tree's (and search results') "open in browser" hand-off for formats
 * a real browser tab can do something useful with.
 *
 * - **PDF** — the host's `HOST_OWNED_EXTS` takes .pdf away from this plugin's
 *   editor entirely, so there is no editor header to hang a button on; the row
 *   menu is the entry, and the browser's own PDF viewer does the rendering.
 * - **Markdown** — browsers have no Markdown renderer, so the new tab shows
 *   the SOURCE text (the media route answers `text/markdown; charset=utf-8`;
 *   Chromium prints it in a `<pre>`). The sidebar's rendered preview stays the
 *   reading surface; this row is for handing the file to the browser (find /
 *   print / translate / a reader extension). The markdown editor's header
 *   deliberately still has no button — see the guide.
 *
 * The panel is Web-only: `canOpenInBrowser()` (desktop-env.ts) gates every
 * caller, because a desktop shell cannot hand a `dsh-app://` popup to the
 * system browser and has no cookie-bearing public URL to give it either.
 *
 * Kept as pure helpers (no React, no component state) so the file tree today
 * and any other row-menu surface later share one definition of "openable",
 * one URL builder, and one popup call — instead of drifting copies.
 */
import { mediaUrl, type SessionScope } from './api.ts'
import { extOf } from './paths.ts'

/** Types with a row-menu entry: browsers render PDF natively and print
 *  Markdown source as text (never a rendered page). */
export const BROWSER_OPENABLE_EXTS: ReadonlySet<string> = new Set(['pdf', 'md', 'markdown'])

/** Case-insensitive, dot-safe extension check. */
export function isBrowserOpenablePath(path: string): boolean {
  return BROWSER_OPENABLE_EXTS.has(extOf(path))
}

/** Authenticated inline media URL for a real browser tab (never a download:
 *  the browser's own PDF viewer / its inline text rendering is the point). */
export function browserOpenUrl(scope: SessionScope, path: string): string {
  return mediaUrl(scope, path)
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
