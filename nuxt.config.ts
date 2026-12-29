export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,                 // a private app: the browser draws the pages, the server only answers /api
  devtools: { enabled: false },
  telemetry: false,
  routeRules: { '/sw.js': { headers: { 'cache-control': 'no-store' } } },   // Cloudflare keeps a .js without this for two hours, so phones went on with the old one
  nitro: { compressPublicAssets: true },   // a third of the size; what is in front of Rankarr may not do it
  css: ['~/assets/main.css'],
  typescript: { strict: true, tsConfig: { compilerOptions: { allowImportingTsExtensions: true, noEmit: true } } },
  app: {
    head: {
      htmlAttrs: { lang: 'en-GB' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#15121b' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
      ],
      link: [
        // use-credentials: without it the browser asks for the manifest signed out, and Cloudflare answers with its login page
        { rel: 'manifest', href: '/manifest.webmanifest', crossorigin: 'use-credentials' },
        { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/icon-192.png' },
      ],
    },
  },
})
