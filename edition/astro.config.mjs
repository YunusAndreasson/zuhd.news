import { defineConfig } from 'astro/config'
// One file a page and no closing slash: /a/{slug} is the address the apps, feeds and shared links already
// use. Scripts are never written into the page, which the site's security policy forbids.
export default defineConfig({
  site: 'https://zuhd.news',
  trailingSlash: 'never',
  scopedStyleStrategy: 'class',
  build: { format: 'file' },
  devToolbar: { enabled: false },
  vite: {
    // Preload Latin, then keep the face that made first paint. Only Latin
    // needs to serve whitespace, or a late load also fetches Latin Extended.
    plugins: [
      {
        name: 'edition-font-display',
        enforce: 'pre',
        transform(css, id) {
          if (id.endsWith('/@fontsource-variable/schibsted-grotesk/index.css'))
            return css
              .replaceAll('font-display: swap', 'font-display: optional')
              .replace('U+D, U+20, U+A0, ', '')
          // Chrome draws an optional face only when it is preloaded, cached or not. When it comes too
          // late the fallback stays, and no line moves. Only Latin needs to serve whitespace here too.
          if (id.endsWith('/@fontsource-variable/source-serif-4/wght.css'))
            return css
              .replaceAll('font-display: swap', 'font-display: optional')
              .replaceAll(/(unicode-range: *)U\+0*20, *U\+0*A0, */gi, '$1')
        },
      },
    ],
    build: {
      target: 'esnext',
      cssTarget: 'esnext',
      // Fold the small component styles into the page. Executable scripts stay external for CSP.
      assetsInlineLimit: (file, content) => file.endsWith('.css') && content.length < 2048,
    },
  },
})
