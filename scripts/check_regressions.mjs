import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { launchRenderer, ready, rendered, stats, watchErrors } from './browser.mjs'

const viewport = { width: 1280, height: 720 }
const { browser } = await launchRenderer()
const server = spawn(process.execPath, ['scripts/preview.mjs'], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
})
const close = once(server, 'close')
const near = (v, expected, eps = 0.001) => expected.every((value, i) => Math.abs(v[i] - value) < eps)

try {
  const output = await Promise.race([
    once(server.stdout, 'data'),
    close.then(() => {
      throw new Error('Không mở được bản xem cục bộ.')
    }),
  ])
  const url = output[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
  assert.ok(url)
  const page = await browser.newPage({ viewport, locale: 'vi-VN' })
  const errors = watchErrors(page)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const debug = (method, ...args) =>
    page.evaluate(([method, ...args]) => window.__LANGBIANG_DEBUG__[method](...args), [method, ...args])
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height })
    await rendered(page, 5)
  }
  const waitForPosition = (p) =>
    page.waitForFunction(
      (expected) =>
        window.__LANGBIANG_DEBUG__.getStats().position.every((v, i) => Math.abs(v - expected[i]) < 0.001),
      p,
      { timeout: 45000 },
    )
  const load = async (xml) => {
    if (!(await page.locator('.picker').count())) await button('Chọn tuyến đường').click()
    await page.locator('input[type=file]').setInputFiles({
      name: 'kiem-tra.gpx',
      mimeType: 'application/gpx+xml',
      buffer: Buffer.from(xml),
    })
  }
  await ready(page, url)
  const home = (await stats(page)).position
  const routes = JSON.parse(readFileSync('public/data/trails.geojson', 'utf8')).features
  for (const route of routes) {
    await debug('selectRoute', route.id)
    const range = page.getByLabel('Tua theo kilômét')
    await range.press('End')
    let current = (await stats(page)).playback
    assert.equal(current.progress, 1)
    assert.equal(current.dist, route.properties.distanceM)
    await range.press('ArrowLeft')
    assert.ok(Math.abs((await stats(page)).playback.dist - (current.dist - 1)) < 1e-7)
    await range.press('Home')
    assert.equal((await stats(page)).playback.dist, 0)
    const box = await range.boundingBox()
    await range.click({ position: { x: box.width - 1, y: box.height * 0.5 } })
    assert.equal((await stats(page)).playback.progress, 1)
    await page.locator('.plot').press('Home')
    assert.equal((await stats(page)).playback.progress, 0)
    await page.locator('.plot').press('End')
    assert.equal((await stats(page)).playback.progress, 1)
  }
  await button('Phát hành trình').click()
  await rendered(page)
  assert.ok((await stats(page)).playback.progress < 0.5)
  await button('Tạm dừng').click()
  console.log('ĐẠT · Hai đầu thanh tua, chuột, bàn phím, biểu đồ và phát lại cả ba tuyến.')

  const summit = await debug('getPeakWorldPos', 'Núi Bà')
  assert.deepEqual(
    await debug('getPeakWorldPos', 'Trạm kiểm soát VQG Bidoup – Núi Bà'),
    await debug('getPeakWorldPos', 'station'),
  )
  await debug('focusPoi', 'nuiba')
  await waitForPosition([summit.x - 10, summit.y + 8.1, summit.z + 12])
  const selected = (await stats(page)).position
  await resize(390, 844)
  assert.ok(near((await stats(page)).position, selected), 'Xoay dọc làm mất góc nhìn đỉnh núi.')
  assert.ok(await page.locator('.focus-card').isVisible())
  await resize(844, 390)
  assert.ok(near((await stats(page)).position, selected), 'Xoay ngang làm mất góc nhìn đỉnh núi.')
  await resize(viewport.width, viewport.height)
  await button('Cài đặt bản đồ').click()
  await page.getByRole('slider', { name: 'Tỉ lệ độ cao' }).press('End')
  await rendered(page)
  assert.equal((await stats(page)).verticalExaggeration, 1.8)
  await button('Khôi phục mặc định').click()
  await button('Đóng cài đặt').click()
  await waitForPosition(home)
  assert.equal((await stats(page)).verticalExaggeration, 1)
  const baseTrees = (await stats(page)).instanceCount
  console.log('ĐẠT · Giữ vị trí sau xoay màn hình và trở về đúng góc nhìn khi đặt lại tỉ lệ.')

  const pt = (lat) => `<trkpt lat="${lat}" lon="108.44"/>`
  const multi = (
    start,
  ) => `<gpx xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>Tên tệp</name></metadata>
    <trk><name>Tuyến nhiều chặng</name><trkseg>${pt(12.03)}${pt(12.04)}</trkseg>
    <trkseg>${pt(start)}${pt(12.05)}</trkseg></trk></gpx>`
  await load(multi(12.04))
  await page.locator('.track-heading').getByText('Tuyến nhiều chặng', { exact: true }).waitFor()
  assert.doesNotMatch(await page.locator('.track-sub').textContent(), /nội suy/)
  await page.waitForFunction(() => Math.abs(window.__LANGBIANG_DEBUG__.getStats().position[0]) < 500)
  await page.waitForTimeout(600)
  const fitted = (await stats(page)).position
  const clearPath = (await stats(page)).instanceCount
  assert.ok(clearPath < baseTrees, 'Tệp thử phải đi qua vị trí có cây.')
  await button('Chọn tuyến đường').click()
  await page.locator('.route-option').first().click()
  await waitForPosition(home)
  assert.equal((await stats(page)).instanceCount, clearPath, 'Cây mọc lại trên tuyến GPX còn hiển thị.')
  await button('Chọn tuyến đường').click()
  await page.locator('.route-option').last().click()
  await waitForPosition(fitted)
  await load(multi(12.041))
  await page.locator('.picker').waitFor({ state: 'detached' })
  assert.match(await page.locator('.track-sub').textContent(), /111 m nội suy/)
  await load(
    '<gpx><rte><name>Đoạn ngắn</name><rtept lat="12.03" lon="108.44"/><rtept lat="12.030014" lon="108.44"/></rte></gpx>',
  )
  await page.locator('.track-heading').getByText('Đoạn ngắn').waitFor()
  assert.match(await page.locator('.track-heading').textContent(), /1,6 m/)
  await page.getByLabel('Tua theo mét').press('End')
  assert.equal((await stats(page)).playback.progress, 1)
  assert.equal(new Set(await page.locator('.axis-x span').allTextContents()).size, 5)
  await load('<gpx><trk>')
  await page.getByRole('alert').waitFor()
  assert.match(await page.getByRole('alert').textContent(), /XML/)
  await button('Đóng danh sách').click()
  assert.match(await page.locator('.track-heading').textContent(), /Đoạn ngắn/)
  await load(`<gpx><trk><trkseg>${pt(12.03)}${pt(12.030014)}${pt(12.03)}</trkseg></trk></gpx>`)
  await page.locator('.picker').waitFor({ state: 'detached' })
  await debug('setPlaybackProgress', 0.5)
  const turn = await debug('geoToWorld', 12.030014, 108.44)
  const center = (await stats(page)).playback
  assert.ok(near([center.x, center.z], [turn[0], turn[2]]), 'Đã bỏ sót điểm quay về trên GPX.')
  assert.ok(center.ascent > 0)
  console.log('ĐẠT · GPX có điểm trùng, khoảng trống, tuyến ngắn, chọn lại và tệp XML hỏng.')

  await debug('selectRoute', 'nuiba')
  for (const [w, h] of [
    [320, 568],
    [360, 640],
    [390, 844],
    [568, 320],
    [667, 375],
    [740, 360],
    [768, 1024],
    [1024, 768],
  ]) {
    await resize(w, h)
    await page.locator('.plot').hover()
    await page.getByRole('tooltip').waitFor()
    const issues = await page.evaluate(() => {
      const issues = []
      const tip = document.querySelector('.profile-tip').getBoundingClientRect()
      const title = document.querySelector('.track-heading').getBoundingClientRect()
      if (tip.left < 0 || tip.right > innerWidth || tip.top < 0 || tip.bottom > title.top)
        issues.push('Chú thích che tiêu đề')
      const controls = document.querySelectorAll(
        '.scrub button, .scrub select, .scrub input, .tools button, .track-heading button, .mast-actions button',
      )
      for (const el of controls) {
        const { x, y, width, height } = el.getBoundingClientRect()
        if (
          x < 0 ||
          y < 0 ||
          x + width > innerWidth + 1 ||
          y + height > innerHeight + 1 ||
          !el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        )
          issues.push(el.getAttribute('aria-label'))
      }
      return issues
    })
    assert.deepEqual(issues, [], `Điều khiển bị che ở ${w}×${h}: ${issues}`)
  }
  console.log('ĐẠT · Kiểm tra phần tử nhận thao tác ở tám kích thước dọc và ngang.')
  assert.deepEqual(errors, [])
  await page.close()

  const broken = await browser.newPage({ viewport: { width: 768, height: 480 } })
  const unhandled = []
  broken.on('pageerror', (error) => unhandled.push(error.message))
  for (const name of ['heightmap.bin', 'horizon.bin', 'landcover_biome.png']) {
    const pattern = '**/data/' + name
    await broken.route(pattern, (r) => r.fulfill({ body: Buffer.from([0, 1, 2, 3]) }), { times: 1 })
    await broken.goto(url)
    await broken.getByRole('alert').waitFor()
    assert.ok((await broken.getByRole('alert').textContent()).includes(name))
    assert.equal(await broken.locator('canvas').count(), 0)
  }
  await broken.getByText('Thử lại').click()
  await broken.waitForFunction(() => window.__LANGBIANG_DEBUG__?.getStats().frame >= 4, null, {
    timeout: 90000,
  })
  const canLose = await broken.evaluate(() => {
    window.loss = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context')
    window.loss?.loseContext()
    return !!window.loss
  })
  if (canLose) {
    await broken.locator('.interrupted').waitFor()
    await broken.evaluate(() => window.loss.restoreContext())
    await broken.locator('.interrupted').waitFor({ state: 'detached' })
    await rendered(broken, 5)
    assert.ok((await stats(broken)).triangles > 0)
  }
  assert.deepEqual(unhandled, [])
  console.log('ĐẠT · Phát hiện ba tệp hỏng, tải lại bản hợp lệ. Thử khôi phục WebGL:', canLose)
} finally {
  await browser.close()
  server.kill()
  await close
}
