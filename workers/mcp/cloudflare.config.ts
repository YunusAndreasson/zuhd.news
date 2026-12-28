import { bindings, defineConfig } from 'cf/config'

// The domain mcp.zuhd.news was added by hand in Cloudflare and is not named here:
// a deploy leaves a domain it does not name alone.
export default defineConfig({
  worker: {
    name: 'zuhd-mcp',
    entrypoint: 'src/index.js',
    compatibilityDate: '2025-04-01',
    compatibilityFlags: ['nodejs_compat'],
    env: {
      RATE_LIMIT: bindings.kv({ id: 'a2b504296a4d4e019319419bb590bc0b' }),
      SITE_ORIGIN: bindings.text('https://zuhd.news')
    }
  }
})
