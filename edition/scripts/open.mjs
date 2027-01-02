// What goes wrong in a browser on the live pages, for the cycle's look at the site (../scripts/lib/live-check.js):
//   node scripts/open.mjs https://zuhd.news / /markets
// Prints a list of script errors as JSON, empty when there are none. Exits 1 when it cannot measure.
import { chromium } from 'playwright'
import { CHROME } from './perf.mjs'

const [site, ...paths] = process.argv.slice(2)
const wrong = new Set()
const browser = await chromium.launch({ executablePath: CHROME })
try {
  await Promise.all(
    paths.map(async (path) => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
      const tell = (text) => wrong.add(`${path}: ${text.split('\n')[0].slice(0, 200)}`)
      page.on('pageerror', (error) => tell(error.message))
      // A script or a style the page's own rules refuse. What the host adds to a page is not ours.
      page.on('console', (m) => {
        if (m.type() === 'error' && /Content Security Policy/.test(m.text()) && !/cdn-cgi/.test(m.text()))
          tell(m.text())
      })
      await page.goto(site + path, { timeout: 20_000 })
      await page.waitForTimeout(1000)
    }),
  )
} finally {
  await browser.close()
}
console.log(JSON.stringify([...wrong]))
