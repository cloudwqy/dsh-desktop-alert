/**
 * Configuration is the part most likely to be broken by a small edit, and the
 * part the panel depends on for every row it renders. These tests pin the merge
 * order, the clamping, and the "unknown value falls back" rules.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULTS, danmakuColor, mergeConfig, normalizeConfig, resolveConfig, sanitizeFont } from '../lib/config.js'

test('defaults stay inside the ranges the panel offers', () => {
  assert.ok(DEFAULTS.danmakuSize >= 12 && DEFAULTS.danmakuSize <= 96)
  assert.ok(DEFAULTS.danmakuOpacity >= 0.1 && DEFAULTS.danmakuOpacity <= 1)
  assert.ok(DEFAULTS.danmakuSeconds >= 2 && DEFAULTS.danmakuSeconds <= 30)
  assert.match(DEFAULTS.danmakuColor, /^#[0-9A-F]{6}$/)
  assert.match(DEFAULTS.danmakuBorderColor, /^#[0-9A-F]{6}$/)
  assert.equal(Object.keys(DEFAULTS).filter((key) => key.startsWith('danmaku')).length, 10)
  assert.equal(DEFAULTS.taskbar, true)
})

test('mergeConfig keeps defaults for keys nothing overrides', () => {
  const merged = mergeConfig({ danmakuSize: 40 })
  assert.equal(merged.danmakuSize, 40)
  assert.equal(merged.danmakuTrack, DEFAULTS.danmakuTrack)
})

test('later sources win', () => {
  const merged = mergeConfig({ danmakuSize: 40 }, { danmakuSize: 52 }, undefined, null)
  assert.equal(merged.danmakuSize, 52)
})

test('normalizeConfig clamps numbers and rejects unknown enum values', () => {
  const merged = normalizeConfig({
    danmakuSize: 500,
    danmakuOpacity: 0,
    danmakuSeconds: 999,
    danmakuTrack: 'middle',
    danmakuMotion: 'spin',
    mode: 'telepathy',
  })
  assert.equal(merged.danmakuSize, 96)
  assert.equal(merged.danmakuOpacity, 0.1)
  assert.equal(merged.danmakuSeconds, 30)
  assert.equal(merged.danmakuTrack, DEFAULTS.danmakuTrack)
  assert.equal(merged.danmakuMotion, DEFAULTS.danmakuMotion)
  assert.equal(merged.mode, DEFAULTS.mode)
})

test('colours are upper-cased and invalid ones fall back', () => {
  const merged = normalizeConfig({ danmakuColor: '#a1b2c3', danmakuBorderColor: 'black' })
  assert.equal(merged.danmakuColor, '#A1B2C3')
  assert.equal(merged.danmakuBorderColor, DEFAULTS.danmakuBorderColor)
})

test('the old boolean colour switch migrates to the mode field', () => {
  const migrated = normalizeConfig({ danmakuRainbow: true })
  assert.equal(migrated.danmakuColorMode, 'random')
  assert.equal('danmakuRainbow' in migrated, false)
})

test('the taskbar switch is a boolean and keeps its default when missing', () => {
  assert.equal(mergeConfig({}).taskbar, true)
  assert.equal(mergeConfig({ taskbar: false }).taskbar, false)
  assert.equal(normalizeConfig({ taskbar: 'false' }).taskbar, false)
})

test('random colour mode ignores the fixed colour', () => {
  const config = normalizeConfig({ danmakuColorMode: 'random', danmakuColor: '#123456' })
  const seen = new Set()
  for (let index = 0; index < 40; index += 1) seen.add(danmakuColor(config))
  assert.ok(seen.size > 1, 'expected more than one colour from the palette')
  assert.equal(danmakuColor(normalizeConfig({ danmakuColor: '#123456' })), '#123456')
})

test('font names are stripped of anything that would break the script', () => {
  assert.equal(sanitizeFont('KaiTi'), 'KaiTi')
  assert.equal(sanitizeFont('"Microsoft YaHei"'), 'Microsoft YaHei')
  assert.equal(sanitizeFont("Bad'Font"), 'BadFont')
  assert.equal(sanitizeFont(''), DEFAULTS.danmakuFont)
  assert.equal(sanitizeFont(undefined), DEFAULTS.danmakuFont)
  assert.equal(sanitizeFont('x'.repeat(200)).length, 64)
})

test('resolveConfig survives a missing or corrupt config file', () => {
  const config = resolveConfig(undefined)
  assert.equal(config.danmakuSize, DEFAULTS.danmakuSize)
  assert.equal(typeof config.mode, 'string')
})
