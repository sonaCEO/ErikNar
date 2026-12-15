import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig, loadEnv } from 'vite'
import { imagetools } from 'vite-imagetools'
import { DEFAULT_SITE_ORIGIN, discoveryFiles } from './discovery-files.js'
import { fileURLToPath } from 'node:url'
import { getSiteOrigin, OG_IMAGE_PATH } from './src/components/seo/metadata.js'

// Every JPG/PNG imported from src/assets is turned into AVIF + WebP + the original format
// in several widths at build time, and the import becomes {sources, img} for <Picture>.
// Nothing to do by hand: drop the file into src/assets and import it as usual.
// Widths larger than the source are skipped, so small pictures don't get upscaled.
const IMAGE_WIDTHS = [96, 192, 320, 480, 640, 800, 1200, 1600, 2000]

async function responsiveImage(url, metadata) {
  if (!url.pathname.includes('/src/assets/') || [...url.searchParams.keys()].length) return new URLSearchParams()
  const { width, format } = await metadata()
  const widths = [...IMAGE_WIDTHS.filter((size) => size < width), width]
  const fallback = format === 'png' ? 'png' : 'jpg'
  return new URLSearchParams({ w: widths.join(';'), format: `avif;webp;${fallback}`, as: 'picture' })
}

// Puts the hero image into index.html as <link rel="preload">, so the browser starts loading it
// together with the JS instead of after React renders the page (Lighthouse "LCP request discovery").
// File names get build hashes, so the AVIF srcset is taken from the built bundle.
// If it is not found (e.g. the file was renamed), the build only warns and the site works as before.
const HERO_IMAGE = 'hero-img'
const HERO_SIZES = '(min-width: 768px) 50vw, 100vw' // keep in sync with <Picture sizes> in hero.jsx

function findHeroSrcset(bundle) {
  const item = `[^\`"'\\s,]*/${HERO_IMAGE}-[\\w-]+\\.avif \\d+w`
  const pattern = new RegExp(`${item}(?:, ${item})*`)
  for (const chunk of Object.values(bundle ?? {})) {

    if (chunk.type !== 'chunk') continue

      const match = chunk.code.match(pattern)

      if (match) return match[0]
  }
  return null
}

function heroPreload() {
  return {
    name: 'hero-image-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const srcset = findHeroSrcset(bundle)

        if (!srcset) {
          console.warn(`[hero-image-preload] AVIF srcset for "${HERO_IMAGE}" not found, preload skipped`)

            return html
        }
        return [{
          tag: 'link',
          attrs: { rel: 'preload', as: 'image', type: 'image/avif', imagesrcset: srcset, imagesizes: HERO_SIZES, fetchpriority: 'high' },
          injectTo: 'head-prepend',
        }]
      },
    },
  }
}

// Emits robots.txt, sitemap.xml, llms.txt and .well-known/ard.json into the build (texts live in
// discovery-files.js) and serves the same files in `npm run dev`.
const DISCOVERY_TYPES = { txt: 'text/plain', xml: 'application/xml', json: 'application/ard+json' }

function discoveryFilesPlugin(origin) {
  return {
    name: 'discovery-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const files = discoveryFiles(origin)
        const name = req.url?.split('?')[0].replace(/^\//, '')
        if (!files[name]) return next()
        res.setHeader('Content-Type', `${DISCOVERY_TYPES[name.split('.').pop()]}; charset=utf-8`)
        res.end(files[name])
      })
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(discoveryFiles(origin))) {
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_SITE_URL')
  const siteUrl = env.VITE_SITE_URL?.trim()
  const siteOrigin = getSiteOrigin(siteUrl)
  if (siteUrl && !siteOrigin) throw new Error('VITE_SITE_URL must be an absolute HTTP(S) site URL.')

  return {
    define: {
      'import.meta.env.VITE_SITE_URL': JSON.stringify(siteOrigin ?? ''),
    },
    plugins: [
      react(),
      babel({ presets: [reactCompilerPreset()] }),
      imagetools({ defaultDirectives: responsiveImage }),
      heroPreload(),
      discoveryFilesPlugin(siteOrigin ?? DEFAULT_SITE_ORIGIN),
      {
        name: 'social-image-origin',
        transformIndexHtml: {
          order: 'pre',
          handler(html) {
            if (!siteOrigin) return html

            const image = `${siteOrigin}${OG_IMAGE_PATH}`.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
            return {
              html: html.replaceAll(`content="${OG_IMAGE_PATH}"`, `content="${image}"`),
              tags: [
                { tag: 'meta', attrs: { property: 'og:url', content: `${siteOrigin}/`, 'data-seo-static': true }, injectTo: 'head' },
                { tag: 'link', attrs: { rel: 'canonical', href: `${siteOrigin}/`, 'data-seo-static': true }, injectTo: 'head' },
              ],
            }
          },
        },
      },
    ],
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
        },
        '/media': {
          target: 'http://localhost:9000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/media/, ''),
        },
      },
    },
  }
})
