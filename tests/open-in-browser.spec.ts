/**
 * The shared "open in browser" vocabulary used by the file tree's row menu,
 * the search results' menu and the Markdown editor header: the extension
 * allow-list, the inline media URL, and the popup call.
 *
 * The two properties that matter beyond the obvious:
 * - the URL must be the SAME page-prefix-safe media URL the rest of the
 *   plugin builds (`mediaUrl` → `hostRouteUrl`), never a hand-pasted origin —
 *   a reverse proxy serves the GUI under a directory prefix;
 * - `?download=1` is NOT used: the point is the browser's own inline rendering
 *   (PDF viewer / text source), not a save;
 * - Markdown additionally carries its base name as a trailing path segment so
 *   a reader extension can match a path ending in `.md`. The segment is
 *   decoration: the media route reads only the query and answers the same
 *   bytes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
// First import: the helper's modules probe document/window at call time.
import './browser-globals.ts'
import {
  BROWSER_OPENABLE_EXTS,
  browserOpenUrl,
  isBrowserOpenablePath,
  openBrowserTab,
} from '../src/client/open-in-browser.ts'
import type { SessionScope } from '../src/client/api.ts'

const scope: SessionScope = { sessionId: 's1', cwd: '/ws' }

/** Replace window.open for one case (browser-globals' window is a plain stub). */
function withWindowOpen(open: ((...args: unknown[]) => unknown) | undefined, body: () => void): void {
  const win = globalThis.window as unknown as { open?: unknown }
  const previous = win.open
  win.open = open
  try {
    body()
  } finally {
    win.open = previous
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete (globalThis as { __DSH_TRANSPORT__?: unknown }).__DSH_TRANSPORT__
})

describe('isBrowserOpenablePath', () => {
  it('accepts PDF and Markdown, case-insensitively', () => {
    expect(isBrowserOpenablePath('/ws/manual.pdf')).toBe(true)
    expect(isBrowserOpenablePath('/ws/MANUAL.PDF')).toBe(true)
    expect(isBrowserOpenablePath('/ws/a.PdF')).toBe(true)
    expect(isBrowserOpenablePath('/ws/README.md')).toBe(true)
    expect(isBrowserOpenablePath('/ws/NOTES.MD')).toBe(true)
    expect(isBrowserOpenablePath('/ws/guide.markdown')).toBe(true)
    expect(isBrowserOpenablePath('/ws/guide.Markdown')).toBe(true)
    expect(BROWSER_OPENABLE_EXTS.has('pdf')).toBe(true)
    expect(BROWSER_OPENABLE_EXTS.has('md')).toBe(true)
    expect(BROWSER_OPENABLE_EXTS.has('markdown')).toBe(true)
  })

  it('rejects other files, lookalike extensions and extensionless names', () => {
    for (const path of [
      '/ws/a.ts', '/ws/a.pdfx', '/ws/a.pdf.txt', '/ws/a.mdx', '/ws/a.md.txt',
      '/ws/README', '/ws/pdf', '/ws/md', '/ws/xhtml',
    ]) {
      expect(isBrowserOpenablePath(path), path).toBe(false)
    }
    // A dot in a DIRECTORY name is not an extension.
    expect(isBrowserOpenablePath('/ws/dir.pdf/file')).toBe(false)
    expect(isBrowserOpenablePath('/ws/docs.md/file')).toBe(false)
  })
})

/** Run one case with a reverse-proxy page base (`hostRouteUrl` reads it). */
function withPageBase(base: string, body: () => void): void {
  const document = globalThis.document as { baseURI?: string }
  const previous = document.baseURI
  Object.defineProperty(document, 'baseURI', { value: base, configurable: true, writable: true })
  try {
    body()
  } finally {
    Object.defineProperty(document, 'baseURI', { value: previous, configurable: true, writable: true })
  }
}

const PROXY_BASE = 'https://host.example.test/dataops/proxy/3080/'

describe('browserOpenUrl', () => {
  it('is the page-prefix-safe inline media URL (never a download)', () => {
    withPageBase(PROXY_BASE, () => {
      const url = browserOpenUrl(scope, '/ws/manual.pdf')
      expect(url).toBe(
        'https://host.example.test/dataops/proxy/3080/sidebar/file'
        + '?sessionId=s1&path=%2Fws%2Fmanual.pdf&cwd=%2Fws',
      )
      expect(url).not.toContain('download=1')
    })
  })

  it('appends the file name for Markdown so reader extensions can match', () => {
    withPageBase(PROXY_BASE, () => {
      const url = browserOpenUrl(scope, '/ws/README.md')
      expect(url).toBe(
        'https://host.example.test/dataops/proxy/3080/sidebar/file/README.md'
        + '?sessionId=s1&path=%2Fws%2FREADME.md&cwd=%2Fws',
      )
      // Decoration only: the query the media route actually reads is intact.
      expect(new URL(url).searchParams.get('path')).toBe('/ws/README.md')
      // A relative path resolves into the query; the suffix is the BASE name.
      expect(browserOpenUrl(scope, 'docs/guide.markdown'))
        .toContain('/sidebar/file/guide.markdown?')
      // Non-ASCII / spaces are encoded in the segment only.
      expect(browserOpenUrl(scope, '/ws/说明 文档.markdown'))
        .toContain('/sidebar/file/%E8%AF%B4%E6%98%8E%20%E6%96%87%E6%A1%A3.markdown?')
      // The name keeps its original case; uppercase `.MD` matching depends on
      // the extension's own manifest, so this only pins the URL builder.
      expect(browserOpenUrl(scope, '/ws/NOTES.MD')).toContain('/sidebar/file/NOTES.MD?')
    })
  })

  it('leaves PDF on the bare media URL (the suffix is Markdown-only)', () => {
    withPageBase(PROXY_BASE, () => {
      expect(browserOpenUrl(scope, '/ws/manual.pdf')).toBe(
        'https://host.example.test/dataops/proxy/3080/sidebar/file'
        + '?sessionId=s1&path=%2Fws%2Fmanual.pdf&cwd=%2Fws',
      )
    })
  })

  it('resolves a relative path against the session cwd', () => {
    expect(browserOpenUrl(scope, 'docs/manual.pdf')).toContain('path=%2Fws%2Fdocs%2Fmanual.pdf')
    expect(browserOpenUrl(scope, 'docs/manual.md')).toContain('path=%2Fws%2Fdocs%2Fmanual.md')
  })
})

describe('openBrowserTab', () => {
  it('opens a real tab with _blank + noopener and reports success', () => {
    const open = vi.fn(() => null)
    withWindowOpen(open, () => {
      expect(openBrowserTab('https://host.example.test/pdf')).toBe(true)
    })
    expect(open).toHaveBeenCalledWith('https://host.example.test/pdf', '_blank', 'noopener')
  })

  it('reports false only when window.open throws (a refusal can look like null)', () => {
    withWindowOpen(() => { throw new Error('blocked') }, () => {
      expect(openBrowserTab('https://host.example.test/pdf')).toBe(false)
    })
    // `noopener` makes a BLOCKED popup and a successful one both return null,
    // so that shape must still count as "launched" (no false failure strip).
    withWindowOpen(() => null, () => {
      expect(openBrowserTab('https://host.example.test/pdf')).toBe(true)
    })
  })
})
