import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixPlan, parseSyncAnswer, pushLabel, syncBlocker } from '../../src/sync'
import { parseWorkspace, type WorkView } from '../../src/workspace'

const view = (over: Record<string, unknown> = {}): WorkView => {
  const l = parseWorkspace({ view: { branch: 'main', upstream: 'origin/main', ahead: 1, behind: 1, ...over } })
  if (l.kind !== 'view') throw new Error('view expected')
  return l.view
}

test('Fetch is always possible once a project is open; Pull and Push need a branch and no operation', () => {
  assert.equal(syncBlocker('fetch', null), 'sync.block.none')
  assert.equal(syncBlocker('pull', null), 'sync.block.none')
  assert.equal(syncBlocker('fetch', view({ operation: 'merge' })), '')
  assert.equal(syncBlocker('fetch', view({ branch: '' })), '')
  for (const k of ['pull', 'push'] as const) {
    assert.equal(syncBlocker(k, view()), '')
    assert.equal(syncBlocker(k, view({ operation: 'rebase' })), 'sync.block.operation')
    assert.equal(syncBlocker(k, view({ branch: '' })), 'sync.block.detached')
  }
})

test('Push waits when there is nothing to send, but a branch with no remote branch can always be published', () => {
  assert.equal(syncBlocker('push', view({ ahead: 0 })), 'sync.block.nothing')
  assert.equal(syncBlocker('push', view({ ahead: 0, upstream: '' })), '')
  assert.equal(syncBlocker('pull', view({ behind: 0 })), '') // Pull still fetches first, so it stays possible
  assert.equal(pushLabel(view()), 'sync.push')
  assert.equal(pushLabel(view({ upstream: '' })), 'sync.publish')
  assert.equal(pushLabel(null), 'sync.push')
})

test('parseSyncAnswer reads messages, a diverged pull, conflicts and problems', () => {
  assert.deepEqual(parseSyncAnswer({ message: 'Pushed', diverged: false }), { kind: 'ok', message: 'Pushed', diverged: false, conflicts: false })
  assert.deepEqual(parseSyncAnswer({ message: '', diverged: true }), { kind: 'ok', message: '', diverged: true, conflicts: false })
  assert.equal((parseSyncAnswer({ message: 'Conflicts found. Resolve them or abort. Restore point: x' }) as { conflicts: boolean }).conflicts, true)
  assert.equal(parseSyncAnswer({ problem: { title: 'Rejected', help: 'Pull first', details: '', fixes: [{ id: 'pull', label: 'Pull first' }] } }).kind, 'problem')
  assert.deepEqual(parseSyncAnswer(undefined), { kind: 'ok', message: '', diverged: false, conflicts: false })
})

test('only fixes the screen understands become buttons; none of them forces anything', () => {
  assert.deepEqual(fixPlan('pull'), { kind: 'sync', op: 'pull' })
  assert.deepEqual(fixPlan('publish'), { kind: 'branch', op: 'publish', then: '' })
  assert.deepEqual(fixPlan('track-pull'), { kind: 'branch', op: 'track-pull', then: 'pull' })
  assert.deepEqual(fixPlan('unlock'), { kind: 'branch', op: 'unlock', then: '' })
  assert.deepEqual(fixPlan('untrack'), { kind: 'branch', op: 'untrack', then: '' })
  assert.deepEqual(fixPlan('stash-retry'), { kind: 'stash-retry' })
  assert.deepEqual(fixPlan('signin'), { kind: 'link', href: '#/accounts' })
  for (const bad of ['delete-force', 'force', 'push --force', '']) assert.equal(fixPlan(bad), null)
})
