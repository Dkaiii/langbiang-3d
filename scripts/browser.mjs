import { chromium } from 'playwright'
import { existsSync } from 'node:fs'

export function executable() {
  return [
    process.env.CHROMIUM_PATH,
    chromium.executablePath(),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find((p) => p && existsSync(p))
}

export async function launchRenderer() {
  const modes = process.env.LANGBIANG_GPU
    ? [process.env.LANGBIANG_GPU]
    : process.platform === 'win32'
      ? ['gl-egl', 'd3d11', 'vulkan', 'swiftshader']
      : ['gl-egl', 'vulkan', 'swiftshader']
  for (const mode of modes) {
    let browser
    try {
      const args = [
        '--enable-webgl',
        '--use-gl=angle',
        '--use-angle=' + mode,
        '--ignore-gpu-blocklist',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        ...(mode === 'vulkan' ? ['--enable-features=Vulkan'] : []),
        ...(mode === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : []),
      ]
      browser = await chromium.launch({ headless: true, executablePath: executable(), args, timeout: 25000 })
      const probe = await browser.newPage()
      const gpu = await probe.evaluate(() => {
        const canvas = document.createElement('canvas'),
          gl = canvas.getContext('webgl2', { antialias: true })
        if (!gl) return null
        const ext = gl.getExtension('WEBGL_debug_renderer_info')
        return {
          renderer: gl.getParameter(gl.RENDERER),
          unmasked: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '',
          float: !!gl.getExtension('EXT_color_buffer_float'),
          maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
        }
      })
      await probe.close()
      console.log('ANGLE', mode, JSON.stringify(gpu))
      if (
        !gpu ||
        !gpu.float ||
        gpu.maxTexture < 4096 ||
        (mode !== 'swiftshader' && /swiftshader|llvmpipe|software rasterizer/i.test(gpu.unmasked))
      ) {
        await browser.close()
        continue
      }
      return { browser, gpu: { mode, ...gpu } }
    } catch (err) {
      console.warn('Không sử dụng được', mode, err.message.slice(0, 400))
      await browser?.close().catch(() => {})
    }
  }
  throw new Error('Không có WebGL 2 kể cả sau khi thử SwiftShader.')
}

export function watchErrors(page) {
  const issues = []
  page.on('console', (m) => {
    if (
      m.type() === 'error' ||
      (m.type() === 'warning' &&
        /invalid_(enum|value|operation)|gl_invalid|failed to compile|shader error|shader.*(?:warning|failed)|incomplete framebuffer|context lost|out of memory|GLSL|webgl.*error/i.test(
          m.text(),
        ))
    ) {
      issues.push(m.text())
      console.error(m.type(), m.text().slice(0, 1200))
    }
  })
  page.on('response', (r) => {
    if (r.status() >= 400) issues.push(r.status() + ' ' + r.url())
  })
  page.on('pageerror', (err) => {
    issues.push(err.stack || err.message)
    console.error(err.message)
  })
  page.on('requestfailed', (r) => {
    if (!r.failure()?.errorText.includes('ABORTED')) issues.push(r.url() + ' ' + r.failure()?.errorText)
  })
  return issues
}
export async function stats(page) {
  return page.evaluate(() => window.__LANGBIANG_DEBUG__.getStats())
}
export async function rendered(page, count = 3) {
  const start = (await stats(page)).frame
  await page.waitForFunction((goal) => window.__LANGBIANG_DEBUG__.getStats().frame >= goal, start + count, {
    timeout: 120000,
  })
}
export async function ready(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(() => window.__LANGBIANG_DEBUG__?.getStats().frame >= 4, null, {
    timeout: 120000,
  })
  await page.evaluate(() => document.fonts.ready)
}
