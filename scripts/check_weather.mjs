import { launchRenderer, watchErrors } from './browser.mjs'
import { preview } from 'vite'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const server = await preview({ preview: { port: 4249, host: '127.0.0.1' } })
const { browser } = await launchRenderer()
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = watchErrors(page)
const button = (name) => page.getByRole('button', { name, exact: true })
mkdirSync('qa_artifacts/.tmp', { recursive: true })
async function snap(name) {
  await page.waitForTimeout(725)
  await page.screenshot({ path: 'qa_artifacts/.tmp/' + name + '.png' })
  console.log(name)
}
try {
  await page.goto(server.resolvedUrls.local[0], { waitUntil: 'networkidle' })
  await button('Thời gian và mây').waitFor()
  await page.waitForTimeout(1300)
  for (const [index, title] of [
    'Sáng sớm',
    'Bình minh săn mây',
    'Trưa nắng',
    'Hoàng hôn',
    'Đêm đầy sao',
  ].entries()) {
    await button('Thời gian và mây').click()
    await page.locator('.presets button').filter({ hasText: title }).click()
    await button('Đóng thời tiết').click()
    await snap('sky-' + index)
    assert.deepEqual(errors, [])
  }
  await button('Thời gian và mây').click()
  await page.locator('.presets button').filter({ hasText: 'Sáng sớm' }).click()
  await page.getByRole('switch', { name: 'Mưa phùn' }).click()
  await page.getByRole('slider', { name: 'Mật độ mây' }).press('End')
  await page.getByRole('slider', { name: 'Độ cao trần mây' }).press('Home')
  await snap('weather-controls')
  await button('Đóng thời tiết').click()
  await button('Cài đặt bản đồ').click()
  await button('Thấp').click()
  await button('Đóng cài đặt').click()
  await snap('weather-low')
  assert.deepEqual(errors, [])
  console.log('ĐẠT · Năm khung giờ, mưa phùn, mây thấp và tắt hậu kỳ.')
} finally {
  await browser.close()
  server.httpServer.close()
}
