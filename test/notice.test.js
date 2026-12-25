/**
 * The wording rules are small but easy to break silently: a duplicated suffix
 * or a missing subagent marker only shows up on someone's desktop. These tests
 * pin the two decisions — no 「常驻」 marker on a line that cannot stay, and a
 * subagent is always named as one.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { danmakuLine, noticeHeading } from '../lib/notice.js'
import { sessionLabel } from '../lib/text.js'

test('an ordinary session keeps its title as the heading', () => {
  assert.equal(noticeHeading('日常琐事问答', false), '日常琐事问答')
})

test('a subagent session is prefixed', () => {
  assert.equal(noticeHeading('代码审查', true), '子代理 · 代码审查')
  assert.equal(noticeHeading('DSH', true), '子代理 · DSH')
})

test('the danmaku line is heading, action, and nothing else', () => {
  assert.equal(danmakuLine('日常琐事问答', '需要你授权', '需要你授权 · Write'), '日常琐事问答 · 需要你授权')
  assert.equal(danmakuLine('日常琐事问答', '本轮完成', '本轮完成 · 摘要'), '日常琐事问答 · 本轮完成')
})

test('the danmaku line carries no toast-only marker', () => {
  const line = danmakuLine('日常琐事问答', '需要你授权', '需要你授权 · Write')
  assert.doesNotMatch(line, /需要授权/, 'the second 「需要授权」 suffix belongs to the toast only')
})

test('an unnamed session shows only what happened', () => {
  assert.equal(danmakuLine('DSH', '本轮完成', '本轮完成 · 最后一段话'), '本轮完成 · 最后一段话')
})

test('a subagent line reads as one sentence', () => {
  assert.equal(danmakuLine(noticeHeading('代码审查', true), '本轮完成', ''), '子代理 · 代码审查 · 本轮完成')
})

test('a missing action does not leave a dangling separator', () => {
  assert.equal(danmakuLine('会话', undefined, ''), '会话')
})

test('the title-service fallback uses the workspace folder and short id', () => {
  assert.equal(
    sessionLabel({ header: { id: 'session-abcdef0123456789', cwd: 'E:/work/novel' } }),
    'novel · abcdef01',
  )
})
