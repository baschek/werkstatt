/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Content-Security-Policy als <meta>, nur im Produktionsbuild (der Dev-Server injiziert Inline-Skripte für HMR).
 * GitHub Pages setzt keine Header; alle Pages-Apps teilen die Herkunft baschek.github.io, die CSP ist die zweite Mauer:
 * keine fremden Skripte, Daten nur zu 'self' und zur TESS-Adresse (Tailscale, *.ts.net).
 *  - script-src: nur 'self'; Inline-Skripte (falls ein Plugin welche einfügt) werden beim Build per SHA-256 freigegeben.
 *  - style-src: nur 'self'. React setzt style={...} über das CSSOM (erlaubt), es gibt kein <style> und kein style="" im HTML.
 *  - img-src: 'self' (icon.svg) und blob: (Kamera-Vorschau, Fotos aus der Offline-Kopie via URL.createObjectURL); kein data:.
 *  - connect-src: 'self', https://*.ts.net (TESS, Adresse wird zur Laufzeit eingegeben) und zusätzlich der Ursprung von
 *    VITE_TESS_URL, falls beim Bauen gesetzt und nicht *.ts.net. localhost ist bewusst nicht erlaubt (Sync gegen einen lokalen Server ist nicht vorgesehen).
 *  - worker-src 'self': Workbox-Service-Worker (sw.js); es gibt keine eigenen Web Worker und kein blob:-Worker.
 */
function cspMeta(extraConnect: string[]): Plugin {
  return {
    name: 'werkstatt-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      async handler(html) {
        const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).filter((c) => c.trim() !== '')
        const hashes = await Promise.all(inline.map(async (c) => {
          const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(c)))
          return `'sha256-${btoa(String.fromCharCode(...d))}'`
        }))
        const policy = [
          "default-src 'self'",
          ["script-src 'self'", ...hashes].join(' '),
          "style-src 'self'",
          "img-src 'self' blob:",
          "font-src 'self'",
          ['connect-src', "'self'", 'https://*.ts.net', ...extraConnect].join(' '),
          "worker-src 'self'",
          "manifest-src 'self'",
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'self'",
        ].join('; ')
        return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' as const }]
      },
    },
  }
}

function tessOrigin(mode: string): string[] {
  const raw = loadEnv(mode, '.', 'VITE_').VITE_TESS_URL
  if (!raw) return []
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && !u.hostname.endsWith('.ts.net') ? [u.origin] : []
  } catch { return [] }
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    cspMeta(tessOrigin(mode)),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Werkstatt',
        short_name: 'Werkstatt',
        description: 'Katalog der Kellerwerkstatt',
        lang: 'de',
        display: 'standalone',
        background_color: '#c3c7cb',
        theme_color: '#0d3b66',
        start_url: './',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,woff2,svg,png}'], navigateFallback: 'index.html' },
    }),
  ],
  build: { chunkSizeWarningLimit: 900 },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
}))
