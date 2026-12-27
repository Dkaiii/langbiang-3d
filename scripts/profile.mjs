import { launchRenderer, watchErrors, ready, stats, rendered } from './browser.mjs'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { port: 4273, host: '127.0.0.1' } })
const { browser } = await launchRenderer()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = watchErrors(page)
  const start = Date.now()
  await ready(page, server.resolvedUrls.local[0])
  console.log('Đã vẽ bốn khung sau', Date.now() - start, 'ms')
  for (const quality of ['medium', 'low', 'high', 'medium']) {
    await page.evaluate((q) => window.__LANGBIANG_DEBUG__.setQuality(q), quality)
    await rendered(page, 5)
    await page.waitForTimeout(2250)
    const s = await stats(page)
    console.log(
      s.quality,
      s.trees,
      s.fps,
      'FPS',
      s.calls,
      'calls',
      s.triangles,
      'triangles',
      s.memory,
      s.workerMs + 'ms',
      s.shadow,
    )
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
  server.httpServer.close()
}
