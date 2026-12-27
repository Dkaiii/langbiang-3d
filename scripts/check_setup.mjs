import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

for (const entry of [
  'AGENTS.md',
  'data_pipeline/input_gpx',
  'public/data',
  'src/scene/terrain',
  'src/scene/foliage',
  'src/scene/landmarks',
  'src/scene/trails',
  'src/scene/atmosphere',
  'src/ui',
  'src/workers',
  'scripts',
  'dist/index.html',
])
  assert.ok(existsSync(entry), entry)
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }))
  assert.ok(existsSync('node_modules/' + name + '/package.json'), name)
console.log('Giai đoạn 0 đạt. Đã kiểm tra thư mục, thư viện và trang được biên dịch.')
