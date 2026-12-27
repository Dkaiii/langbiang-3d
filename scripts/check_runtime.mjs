import assert from 'node:assert/strict'
import { preview } from 'vite'
import { launchRenderer, ready, rendered, stats, watchErrors } from './browser.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'

const { browser, gpu } = await launchRenderer()
const server = await preview({ preview: { host: '127.0.0.1', port: 4276 } })
const log = { gpu, cycles: [], modes: {} }
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'vi-VN' })
  const errors = watchErrors(page)
  let workers = 0,
    closed = 0
  page.on('worker', (w) => {
    workers++
    w.on('close', () => closed++)
  })
  const run = (key, ...args) =>
    page.evaluate(([k, ...values]) => window.__LANGBIANG_DEBUG__[k](...values), [key, ...args])
  await ready(page, server.resolvedUrls.local[0])
  await rendered(page)
  assert.ok(workers >= 1 && closed === workers, 'Worker chưa dừng sau khi trả bộ đệm')
  log.workers = { workers, closed }
  for (const zoom of [1.8, 1]) {
    await run('setVerticalExaggeration', zoom)
    await rendered(page, 4)
    for (const id of ['nuiba', 'nuiong', 'radar', 'gate', 'station', 'lake']) {
      const p = await run('getPeakWorldPos', id)
      const g = await run('worldToGeo', p.x, p.z)
      const [x, , z] = await run('geoToWorld', g.lat, g.lon)
      assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-6)
      await run('setCamera', [x - 8, p.y - 60, z + 15], [x, p.y, z])
      await rendered(page, 4)
      const [cx, h, cz] = (await stats(page)).position
      const ground = await run('sampleFloor', cx, cz)
      assert.ok(h >= ground + 4.999, 'Xuyên địa hình tại ' + id)
    }
  }
  await run('setCamera', [-5250, 2050, 6950], [-2930, 345, 900])
  for (let j = 0; j < 3; j++) {
    for (const [quality, time, vertical] of [
      ['high', 21, 1.8],
      ['low', 12, 1.3],
      ['medium', 6.75, 1],
    ]) {
      await run('setQuality', quality)
      await run('setTimeOfDay', time)
      await run('setVerticalExaggeration', vertical)
      await rendered(page, 8)
      const s = await stats(page)
      assert.equal(s.quality, quality)
      assert.equal(s.instanceCount, { low: 8000, medium: 20000, high: 45000 }[quality])
      assert.equal(s.shadow, quality !== 'low')
      assert.equal(s.clock, time)
      assert.equal(s.verticalExaggeration, vertical)
      assert.deepEqual(errors, [])
    }
    await page.waitForTimeout(410)
    const { memory } = await stats(page)
    console.log('Tài nguyên sau chu kỳ', j + 1, memory)
    log.cycles.push(memory)
  }
  const first = log.cycles[0],
    last = log.cycles.at(-1)
  assert.ok(
    last.geometries <= first.geometries + 1 && last.textures <= first.textures + 1,
    'Tài nguyên tăng theo số lần đổi cấu hình.',
  )
  for (const [id, mode] of [
    ['nuiba', 'chase'],
    ['jeep', 'cinema'],
    ['radar', 'orbit'],
  ]) {
    await run('selectRoute', id)
    await run('setPlaybackProgress', 0.29)
    await page.getByLabel('Tốc độ phát').selectOption('10')
    await page.getByLabel('Chế độ máy quay').selectOption(mode)
    await page.waitForTimeout(1400)
    await page.getByRole('button', { name: 'Phát hành trình', exact: true }).click()
    const data = await page.evaluate(async () => {
      const d = window.__LANGBIANG_DEBUG__
      let min = Infinity,
        frames = 0
      const start = performance.now(),
        initial = d.getStats().playback.progress
      do {
        await new Promise(requestAnimationFrame)
        const s = d.getStats()
        const [x, y, z] = s.position
        min = Math.min(min, y - d.sampleFloor(x, z))
        frames++
      } while (performance.now() - start < 2350 || frames < 8)
      return { initial, progress: d.getStats().playback.progress, margin: min, frames }
    })
    console.log(id, mode, data)
    assert.ok(data.progress > data.initial)
    assert.ok(data.margin >= (mode === 'chase' ? 11.999 : 4.999), mode + ' bị xuyên địa hình')
    log.modes[id] = { mode, ...data }
    await run('setPlaybackProgress', 0.9999)
    await page.getByRole('button', { name: 'Phát hành trình', exact: true }).click()
    await page.waitForFunction(() => !window.__LANGBIANG_DEBUG__.getStats().playback.playing)
    assert.equal((await stats(page)).playback.progress, 1)
  }
  assert.deepEqual(errors, [])
  mkdirSync('qa_artifacts/.tmp', { recursive: true })
  writeFileSync('qa_artifacts/.tmp/runtime.json', JSON.stringify(log, null, 2))
  console.log('ĐẠT · Worker, tài nguyên GPU, sáu vị trí và ba chế độ camera.')
} finally {
  await browser.close()
  server.httpServer.close()
}
