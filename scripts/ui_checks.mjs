import { mkdirSync } from 'node:fs'
import { launchRenderer, watchErrors } from './browser.mjs'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { pathToFileURL } from 'node:url'

export async function checkUI(page, baseUrl, artifacts = false) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const snap = async (name) => {
    if (artifacts) await page.screenshot({ path: 'qa_artifacts/.tmp/' + name + '.png' })
  }
  await page.goto(baseUrl, { waitUntil: 'networkidle' })
  await button('Mở biểu đồ độ cao').waitFor()
  await page.waitForFunction(() => document.querySelector('.pin-nuiba')?.style.visibility === 'visible')
  await page.evaluate(() => document.fonts.ready)
  await snap('home')
  await button('Mở biểu đồ độ cao').click()
  const profile = page.locator('[data-qa=profile]')
  const box = await profile.boundingBox()
  await profile.hover({ position: { x: box.width * 0.44, y: box.height * 0.5 } })
  assert.ok(Math.abs(+(await profile.getAttribute('aria-valuenow')) - 44) <= 1)
  assert.match(await page.getByRole('tooltip').textContent(), /Naismith/)
  await snap('profile')
  await page.getByLabel('Tốc độ phát').selectOption('10')
  await page.getByLabel('Chế độ máy quay').selectOption('chase')
  await button('Phát hành trình').click()
  await page.waitForFunction(
    () => +document.querySelector('[data-qa=profile]').getAttribute('aria-valuenow') >= 46,
  )
  await button('Tạm dừng').click()
  await page.waitForTimeout(1450)
  await snap('chase')
  await button('Thu gọn hành trình').click()
  await button('Trở về toàn cảnh').click()
  await button('Chọn tuyến đường').click()
  await snap('routes')
  const picker = await page.locator('.picker').boundingBox()
  assert.ok(
    picker.x >= 0 && picker.x + picker.width <= 1280 && picker.y >= 0 && picker.y + picker.height <= 720,
    'Danh sách tuyến nằm ngoài cửa sổ',
  )
  await page.getByText('Đường lên Đồi Radar', { exact: true }).click()
  assert.match(await page.locator('.track-heading').textContent(), /4,94 km/)
  await button('Chọn tuyến đường').click()
  await page.getByText('Xe Jeep và đi bộ', { exact: true }).click()
  assert.match(await page.locator('.track-sub').textContent(), /Đi bộ/)
  await button('Chọn tuyến đường').click()
  const load = async (data) =>
    page
      .locator('input[type=file]')
      .setInputFiles({ name: 'ban-do.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(data) })
  await load('<gpx><trk><trkseg><trkpt lat="0" lon="0"/></trkseg></trk></gpx>')
  assert.match(await page.getByRole('alert').textContent(), /vượt khung/)
  await load(
    '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Thử tuyến Núi Bà</name><trkseg><trkpt lat="12.045" lon="108.44"><ele>100</ele><time>2026-10-11T00:00:00Z</time></trkpt><trkpt lat="12.0472" lon="108.44"><ele>50</ele><time>2026-10-11T00:01:00Z</time></trkpt></trkseg></trk></gpx>',
  )
  await page.getByText('Thử tuyến Núi Bà', { exact: true }).waitFor()
  assert.match(await page.locator('.track-heading').textContent(), /0,24 km/)
  assert.doesNotMatch(await page.locator('.axis-y').textContent(), /^100 m/)
  await button('Thu gọn hành trình').click()
  await button('Cài đặt bản đồ').click()
  await page.getByRole('switch', { name: 'Nhãn địa danh' }).click()
  assert.equal(await page.locator('.pin').count(), 0)
  await page.getByRole('switch', { name: 'Nhãn địa danh' }).click()
  await button('Thấp').click()
  await page.getByRole('slider', { name: 'Tỉ lệ độ cao' }).press('End')
  assert.equal(await page.getByRole('slider', { name: 'Tỉ lệ độ cao' }).inputValue(), '1.8')
  await button('Khôi phục mặc định').click()
  await button('Đóng cài đặt').click()
  await button('Thông tin và địa điểm').click()
  assert.equal(await page.locator('.location').count(), 6)
  assert.match(await page.locator('.locations').textContent(), /2 điểm ghi cao độ/)
  assert.match(await page.locator('.locations').textContent(), /1 phút/)
  await page.locator('.location').first().click()
  await page.waitForTimeout(2550)
  await snap('summit')
  await button('Toàn cảnh').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(2150)
  await snap('mobile')
  await button('Mở biểu đồ độ cao').click()
  await snap('mobile-profile')
  await button('Thông tin và địa điểm').click()
  await snap('mobile-info')
  for (const selector of ['.drawer', '.trip-expanded', '.masthead']) {
    const rect = await page.locator(selector).boundingBox()
    assert.ok(rect.x >= -1 && rect.x + rect.width <= 391 && rect.y + rect.height <= 845, selector)
  }
  console.log('ĐẠT · Chọn tuyến, biểu đồ, tua và phát, nhập GPX, tỉ lệ, nhãn, địa điểm, bố cục 390 px.')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await preview({ preview: { port: 4247, host: '127.0.0.1' } })
  const { browser } = await launchRenderer()
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = watchErrors(page)
  mkdirSync('qa_artifacts/.tmp', { recursive: true })
  try {
    await checkUI(page, server.resolvedUrls.local[0], true)
    assert.deepEqual(errors, [])
  } catch (e) {
    console.error(e)
    await page.screenshot({ path: 'qa_artifacts/.tmp/ui-error.png' })
    process.exitCode = 1
  } finally {
    await browser.close()
    server.httpServer.close()
  }
}
