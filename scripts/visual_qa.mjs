/**
 * End-to-end regression capture of the production bundle. No requests to live GIS.
 * Run from the root via node scripts/visual_qa.mjs. The animation clock is driven
 * in 1/24 s steps so software rendering cannot make the clip stutter or run long.
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { preview } from 'vite'
import { launchRenderer, ready, rendered, stats, watchErrors } from './browser.mjs'

const out = 'qa_artifacts',
  temp = join(out, '.tmp')
mkdirSync(temp, { recursive: true })
const report = {
  date: new Date().toISOString(),
  viewport: { width: 1280, height: 720 },
  benchmark: {
    durationMs: 2400,
    deviceScaleFactor: 1,
    timeOfDay: 6.75,
    passes: 'scene, shadows and enabled effects',
  },
  measurements: {},
  shots: [],
  errors: [],
}
function run(command, args, opts = {}) {
  const r = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, ...opts })
  if (r.error || r.status !== 0) throw r.error || new Error(r.stderr || 'Lệnh thất bại ' + command)
  return r
}
function build() {
  const local = '.tools/npm/bin/npm-cli.js',
    npm = process.env.npm_execpath || (existsSync(local) ? local : null)
  if (npm) run(process.execPath, [npm, 'run', 'build'], { stdio: 'inherit' })
  else if (process.platform === 'win32')
    run('cmd.exe', ['/d', '/c', 'npm.cmd', 'run', 'build'], { stdio: 'inherit' })
  else run('npm', ['run', 'build'], { stdio: 'inherit' })
}
function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH
  if (spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0) return 'ffmpeg'
  const py = ['.venv/Scripts/python.exe', '.venv/bin/python'].find(existsSync) || 'python'
  return run(py, ['-c', 'import imageio_ffmpeg as i;print(i.get_ffmpeg_exe())']).stdout.trim()
}
function analyze(png) {
  const { width, height, data } = PNG.sync.read(png)
  assert.equal(width, 1280)
  assert.equal(height, 720)
  let s = 0,
    sq = 0,
    n = 0,
    white = 0,
    black = 0
  for (let i = 0; i < data.length; i += 16) {
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    s += lum
    sq += lum * lum
    n++
    if (lum > 252) white++
    if (lum < 3) black++
  }
  const sigma = Math.sqrt(sq / n - (s / n) ** 2)
  assert.ok(
    sigma > 10 && white / n < 0.18 && black / n < 0.3,
    'Ảnh trống hoặc vùng sáng/tối bị cắt quá nhiều',
  )
  return {
    mean: +(s / n).toFixed(2),
    contrast: +sigma.toFixed(2),
    whiteFraction: white / n,
    blackFraction: black / n,
  }
}
const debug = (page, method, ...args) =>
  page.evaluate(([method, ...values]) => window.__LANGBIANG_DEBUG__[method](...values), [method, ...args])
const stopOnError = () =>
  assert.deepEqual(report.errors, [], 'Lỗi trình duyệt, HTTP hoặc WebGL: ' + report.errors.join('\n'))
async function shot(page, name) {
  await rendered(page, 5)
  await page.waitForTimeout(270)
  const bytes = await page.screenshot({ path: join(out, name + '.png'), timeout: 120000 })
  stopOnError()
  const measured = await stats(page)
  report.shots.push({ name, ...analyze(bytes), stats: measured })
  console.log(name, measured.drawCalls, 'lượt vẽ,', measured.triangles, 'tam giác.')
}
async function benchmarks(page) {
  for (const [level, total] of [
    ['low', 8000],
    ['high', 45000],
    ['medium', 20000],
  ]) {
    await debug(page, 'setQuality', level)
    await rendered(page, 6)
    await page.waitForTimeout(1050)
    const t = await page.evaluate(() => [performance.now(), window.__LANGBIANG_DEBUG__.getStats().frame])
    await page.waitForTimeout(report.benchmark.durationMs)
    const [now, s] = await page.evaluate(() => [performance.now(), window.__LANGBIANG_DEBUG__.getStats()])
    const measuredFps = Math.round((10000 * (s.frame - t[1])) / (now - t[0])) / 10
    assert.equal(s.instanceCount, total)
    assert.ok(s.drawCalls > 0 && s.triangles > 0 && s.quality === level && measuredFps > 0)
    report.measurements[level] = { ...s, measuredFps }
    console.log(level, s.trees, measuredFps, 'FPS', s.drawCalls, 'calls', s.triangles, 'triangles')
    stopOnError()
  }
}
function spline(keys, t) {
  const f = t * (keys.length - 1),
    i = Math.min(keys.length - 2, Math.floor(f)),
    u = f - i
  const a = keys[Math.max(i - 1, 0)],
    b = keys[i],
    c = keys[i + 1],
    d = keys[Math.min(i + 2, keys.length - 1)]
  return b.map(
    (v, k) =>
      0.5 *
      (2 * v +
        (-a[k] + c[k]) * u +
        (2 * a[k] - 5 * v + 4 * c[k] - d[k]) * u * u +
        (-a[k] + 3 * v - 3 * c[k] + d[k]) * u * u * u),
  )
}
async function flythrough(page, ffmpeg) {
  const path = join(out, 'flythrough.webm')
  const fps = 24,
    num = 6 * fps
  const ba = await debug(page, 'getPeakWorldPos', 'nuiba')
  const positions = [
    [-5770, 172, 3310],
    [-6020, 202, 3150],
    [-6120, 278, 2880],
    [-5830, 471, 2660],
    [-5120, 712, 2530],
    [-4100, 947, 2320],
    [-2870, 1040, 2050],
    [-1740, 1097, 1570],
    [-828, 1040, 904],
    [-314, 967, 458],
    [-86, 881, 183],
    [18, 822, 55],
    [ba.x - 12, ba.y + 10, ba.z + 15],
  ]
  const targets = [
    [-5840, 86, 2360],
    [-5570, 101, 2250],
    [-4870, 296, 1980],
    [-3250, 507, 1550],
    [-1820, 591, 1050],
    [-590, 645, 460],
    [-110, 710, 121],
    [43, 752, 12],
    [ba.x, ba.y - 10, ba.z],
    [ba.x, ba.y + 3, ba.z],
    [ba.x, ba.y + 3, ba.z],
    [ba.x, ba.y + 3, ba.z],
    [ba.x, ba.y + 3, ba.z],
  ]
  await debug(page, 'setClean', true)
  await debug(page, 'setTimeOfDay', 6.75)
  await debug(page, 'setCloudDensity', 0.13)
  await debug(page, 'setCamera', positions[0], targets[0])
  await rendered(page, 5)
  const encoder = spawn(
    ffmpeg,
    [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-vcodec',
      'png',
      '-i',
      'pipe:0',
      '-an',
      '-vf',
      'format=yuv420p',
      '-c:v',
      'libvpx-vp9',
      '-row-mt',
      '1',
      '-threads',
      '6',
      '-deadline',
      'good',
      '-cpu-used',
      '4',
      '-crf',
      '18',
      '-b:v',
      '0',
      '-g',
      '72',
      path,
    ],
    { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] },
  )
  let err = ''
  encoder.stderr.on('data', (b) => {
    err += b
  })
  const done = once(encoder, 'close')
  try {
    for (let i = 0; i < num; i++) {
      const linear = i / (num - 1)
      const end = Math.max(0, (linear - 0.8) / 0.2)
      const t = Math.min(1, linear + 0.2 * end * end * (1 - end))
      const eye = spline(positions, t),
        look = spline(targets, t)
      await page.evaluate(
        async ({ eye, look, time }) => {
          const api = window.__LANGBIANG_DEBUG__
          api.setSceneTime(time)
          api.setCamera(eye, look)
          await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
        },
        { eye, look, time: 7 + i / fps },
      )
      const image = await page.screenshot({ timeout: 120000 })
      if (!encoder.stdin.write(image)) await once(encoder.stdin, 'drain')
      if ((i + 1) % 24 === 0) {
        console.log('Clip', i + 1, '/', num)
        stopOnError()
      }
    }
  } finally {
    encoder.stdin.end()
  }
  const [code] = await done
  assert.equal(code, 0, err)
  // Decode the actual WebM end-to-end. The contact sheet is made from the clip,
  // not from the six stills or pre-encoding frames.
  const check = run(ffmpeg, ['-hide_banner', '-i', path, '-map', '0:v:0', '-f', 'null', '-']).stderr
  assert.match(check, /Duration: 00:00:06\.00/)
  assert.match(check, /frame=\s*144\b/)
  assert.match(check, /1280x720/)
  run(ffmpeg, [
    '-loglevel',
    'error',
    '-y',
    '-i',
    path,
    '-vf',
    "select='eq(n,0)+eq(n,24)+eq(n,48)+eq(n,72)+eq(n,96)+eq(n,120)+eq(n,136)+eq(n,143)',scale=444:250,tile=2x4",
    '-frames:v',
    '1',
    join(temp, 'filmstrip.png'),
  ])
  const pixels = 160 * 90
  const gray = run(
    ffmpeg,
    ['-v', 'error', '-i', path, '-vf', 'scale=160:90,format=gray', '-f', 'rawvideo', '-'],
    { encoding: null, maxBuffer: pixels * (num + 2) },
  ).stdout
  assert.equal(gray.length, pixels * num)
  const changes = []
  for (let f = 1; f < num; f++) {
    let delta = 0
    for (let k = f * pixels; k < (f + 1) * pixels; k++) delta += Math.abs(gray[k] - gray[k - pixels])
    changes.push(delta / pixels)
  }
  const maxDelta = Math.max(...changes),
    minDelta = Math.min(...changes)
  assert.ok(maxDelta < 60 && minDelta > 0, 'Chuyển cảnh bất thường hoặc khung lặp')
  report.clip = {
    path,
    duration: 6,
    frames: num,
    fps,
    bytes: statSync(path).size,
    meanAbsoluteLumaChange: { max: maxDelta, min: minDelta },
  }
  console.log('Đã giải mã đủ 144 khung, 6 giây, 1280×720.')
}

build()
const ffmpeg = ffmpegPath()
const server = await preview({ preview: { host: '127.0.0.1', port: 4190 } })
let browser
try {
  const launched = await launchRenderer()
  browser = launched.browser
  report.gpu = launched.gpu
  const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1, locale: 'vi-VN' })
  report.errors = watchErrors(page)
  page.on('request', (r) => {
    if (!r.url().startsWith(server.resolvedUrls.local[0]) && !/^(blob:|data:)/.test(r.url()))
      report.errors.push('Yêu cầu bên ngoài: ' + r.url())
  })
  await ready(page, server.resolvedUrls.local[0])
  await page.mouse.move(3, 3)
  await debug(page, 'setTimeOfDay', 6.75)
  await benchmarks(page)
  const all = await page.evaluate(() => {
    const d = window.__LANGBIANG_DEBUG__
    return ['Núi Bà', 'Núi Ông', 'Đồi Radar', 'lake'].map((name) => d.getPeakWorldPos(name))
  })
  const [ba, ong, radar, lake] = all
  assert.ok(ba.y > ong.y && ong.y > radar.y && radar.y > lake.y)
  const metadata = JSON.parse(readFileSync('dist/data/metadata.json', 'utf8'))
  const routeData = JSON.parse(readFileSync('dist/data/trails.geojson', 'utf8')).features
  const files = readFileSync('dist/data/heightmap.bin')
  assert.equal(files.length, metadata.width * metadata.height * 4)
  let min = Infinity,
    max = -Infinity
  for (let off = 0; off < files.length; off += 4) {
    const value = files.readFloatLE(off)
    assert.ok(Number.isFinite(value))
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  assert.equal(metadata.minElev, min)
  assert.equal(metadata.maxElev, max)
  const peaks = [ba, ong, radar].map((p, i) => {
    const reference = [2167, 2124, 1929][i]
    const elevation = +(p.y + min).toFixed(2)
    assert.ok(Math.abs(elevation - reference) <= 50 && Math.abs(elevation - p.elevation) <= 0.011)
    return {
      name: ['Núi Bà', 'Núi Ông', 'Đồi Radar'][i],
      elevation,
      reference,
      difference: +(elevation - reference).toFixed(2),
    }
  })
  report.gis = {
    width: metadata.width,
    height: metadata.height,
    bytes: files.length,
    nonFinite: 0,
    min,
    max,
    peaks,
    year: metadata.satelliteYear,
    worldCoverTiles: metadata.worldCoverTiles,
    osmElements: metadata.osmElements,
    gpx: metadata.gpx,
    terrain: metadata.terrain,
    lakeLevel: metadata.lake.level,
    routes: routeData.map(({ id, properties: p }) => ({
      id,
      distance: p.distanceM,
      source: p.baseSource,
      interpolated: +p.gaps.reduce((sum, g) => sum + g.meters, 0).toFixed(2),
    })),
  }
  await debug(page, 'setVerticalExaggeration', 1.8)
  await rendered(page, 3)
  assert.ok(Math.abs((await debug(page, 'getPeakWorldPos', 'nuiba')).y - ba.y * 1.8) < 0.01)
  await debug(page, 'setVerticalExaggeration', 1)
  await debug(page, 'setSceneTime', 10)
  await rendered(page, 4)
  for (const id of ['nuiba', 'nuiong', 'radar', 'lake']) {
    const pin = page.locator('[data-poi="' + id + '"] .pin-content')
    assert.ok(await pin.isVisible(), 'Thiếu nhãn ' + id)
  }
  await shot(page, '01_overview')
  await debug(page, 'focusPoi', 'nuiba')
  await page.waitForTimeout(2200)
  await debug(page, 'setClean', true)
  await debug(page, 'setTimeOfDay', 14.5)
  await debug(page, 'setCloudDensity', 0.11)
  await debug(page, 'setCamera', [ba.x - 10, ba.y + 8.1, ba.z + 12], [ba.x, ba.y + 3, ba.z])
  await shot(page, '02_nuiba_summit')
  await debug(page, 'setTimeOfDay', 8.5)
  await debug(
    page,
    'setCamera',
    [radar.x + 40, radar.y + 7.1, radar.z - 2.5],
    [radar.x - 119, radar.y + 9, radar.z + 48],
  )
  await shot(page, '03_radar_hill')
  await debug(page, 'setTimeOfDay', 7.35)
  await debug(page, 'setCloudDensity', 0.08)
  await debug(page, 'setCamera', [-6020, lake.y + 8.5, 3330], [-5460, lake.y + 111, 2080])
  await shot(page, '04_lake_dankia')
  await debug(page, 'setClean', false)
  await debug(page, 'setTimeOfDay', 10.5)
  await debug(page, 'selectRoute', 'nuiba')
  await debug(page, 'setPlaybackProgress', 0.446)
  const at = (await stats(page)).playback
  const y = await debug(page, 'sampleHeight', at.x, at.z)
  await debug(page, 'setCamera', [at.x - 25, y + 34, at.z + 19], [at.x + 3, y - 1, at.z])
  await page.getByRole('button', { name: 'Phát hành trình', exact: true }).click()
  await page.mouse.move(3, 3)
  await debug(page, 'setSceneTime', 10.05)
  await rendered(page, 4)
  const during = (await stats(page)).playback
  assert.ok(during.playing && during.progress > 0.446 && during.progress < 0.448)
  await shot(page, '05_trail_forest')
  await debug(page, 'setClean', true)
  await debug(page, 'setTimeOfDay', 5.5)
  await debug(page, 'setCamera', [-4230, 1060, 4000], [-1100, 540, 1290])
  await shot(page, '06_sunrise_cloudsea')
  await flythrough(page, ffmpeg)
  stopOnError()
  report.dataBytes = readdirSync('public/data').reduce((s, k) => s + statSync('public/data/' + k).size, 0)
  console.log('ĐẠT · 6 PNG và 1 WebM, không có lỗi trình duyệt.')
} finally {
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  await browser?.close()
  server.httpServer.close()
}
