import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ResourceManager } from '../../src/browser/resource-manager/resource-manager'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { SkillRuntimeManager } from '../../src/skills/runtime/skill-runtime-manager'
import { SkillRuntimeRegistry } from '../../src/skills/runtime/skill-runtime-registry'

function makeRuntime(prefsPath?: string, mode: 'low-memory' | 'balanced' | 'performance' = 'low-memory') {
  const rm = new ResourceManager(mode)
  const audit = new AuditLogger()
  const gate = new ApprovalGate(audit)
  const registry = new SkillRuntimeRegistry()
  registry.register({
    id: 'heavy-test-engine',
    name: 'Heavy Test Engine',
    description: 'Installed heavy test engine',
    category: 'ocr',
    resourceClass: 'heavy',
    installed: true,
    defaultIdleTimeoutMs: 120_000,
    defaultAutoActivate: false,
    requiresApproval: false,
    capabilities: ['ocr_test'],
  })
  const mgr = new SkillRuntimeManager(rm, gate, audit, {
    preferencesPath: prefsPath,
    registry,
  })
  return { mgr, rm, gate, audit }
}

describe('Phase 7A — On-Demand Skill Runtime Manager', () => {
  it('enforces disabled state, agent cannot override disabled, and enabled skill can start/stop', async () => {
    const { mgr } = makeRuntime()
    await mgr.setUserEnabled('native-screenshot', false)

    // 1 & 4: Disabled skill cannot start by user or agent
    const userStartDisabled = await mgr.startSkill('native-screenshot', 'user')
    expect(userStartDisabled.ok).toBe(false)
    const agentStartDisabled = await mgr.startSkill('native-screenshot', 'agent')
    expect(agentStartDisabled.ok).toBe(false)

    // 2 & 3: Enabled skill can start for user and agent
    await mgr.setUserEnabled('native-screenshot', true)
    const agentStart = await mgr.startSkill('native-screenshot', 'agent')
    expect(agentStart.ok).toBe(true)
    expect(agentStart.snapshot?.status).toBe('idle')

    // 5: Manual stop works
    const stopped = await mgr.stopSkill('native-screenshot', 'user')
    expect(stopped.ok).toBe(true)
    expect(stopped.snapshot?.status).toBe('ready')
  })

  it('unloads idle engines on timeout while never terminating active jobs', async () => {
    const { mgr } = makeRuntime()
    let stopCalls = 0
    mgr.registerAdapter('native-screenshot', {
      start: async () => {},
      stop: async () => { stopCalls++ },
    })

    mgr.setUserPreferences('native-screenshot', { idleTimeoutMs: 10_000 })
    await mgr.startSkill('native-screenshot', 'user')

    // 7: Active job is NOT terminated by sweep or normal stop
    let releaseJob!: () => void
    const jobPromise = mgr.executeSkillJob(
      'native-screenshot',
      'agent',
      undefined,
      () => new Promise<string>((resolve) => { releaseJob = () => resolve('done') }),
    )
    await new Promise((r) => setTimeout(r, 10))
    const duringJobSweep = await mgr.sweepIdleSkills(Date.now() + 500_000)
    expect(duringJobSweep).toEqual([])
    const blockedStop = await mgr.stopSkill('native-screenshot', 'user', false)
    expect(blockedStop.ok).toBe(false)

    releaseJob()
    const jobRes = await jobPromise
    expect(jobRes.ok).toBe(true)
    expect(jobRes.result).toBe('done')

    // 6: Once idle past timeout, sweep unloads it cleanly
    const unloaded = await mgr.sweepIdleSkills(Date.now() + 20_000)
    expect(unloaded).toContain('native-screenshot')
    expect(stopCalls).toBe(1)
    expect(mgr.getSnapshot('native-screenshot')?.status).toBe('ready')
  })

  it('deduplicates concurrent starts and recovers from process failure', async () => {
    const { mgr } = makeRuntime()
    let startCount = 0
    let shouldFail = true

    mgr.registerAdapter('native-screenshot', {
      start: async () => {
        startCount++
        await new Promise((r) => setTimeout(r, 20))
        if (shouldFail) throw new Error('Engine crashed on startup')
      },
    })

    // 8: Process failure sets error status cleanly without crashing
    const failed = await mgr.startSkill('native-screenshot', 'user')
    expect(failed.ok).toBe(false)
    expect(failed.snapshot?.status).toBe('error')

    // Recover on next start
    shouldFail = false
    const [r1, r2] = await Promise.all([
      mgr.startSkill('native-screenshot', 'user'),
      mgr.startSkill('native-screenshot', 'agent'),
    ])
    expect(r1.ok && r2.ok).toBe(true)
    // 9: Concurrent starts share one instance (1 failed + 1 recovered = 2 total starts, not 3)
    expect(startCount).toBe(2)
    expect(r1.snapshot?.instanceId).toBe(r2.snapshot?.instanceId)
  })

  it('handles unavailable future skills, persists preferences across restart, integrates ResourceManager, and blocks unsafe params', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-skills-'))
    const prefsFile = path.join(tmpDir, 'skills-prefs.json')

    const { mgr } = makeRuntime(prefsFile, 'low-memory')
    // 10: Uninstalled future skill reports unavailable without crashing
    const futureRes = await mgr.startSkill('paddleocr', 'agent')
    expect(futureRes.ok).toBe(false)
    expect(futureRes.error).toMatch(/not installed/i)
    expect(mgr.registry.discoverCapabilities('ocr').length).toBeGreaterThanOrEqual(4)

    // 12: ResourceManager low-memory policy caps heavy idle timeout to <= 60s
    const eff = mgr.resourcePolicy.getEffectiveIdleTimeoutMs(
      mgr.registry.get('heavy-test-engine')!,
      120_000,
    )
    expect(eff).toBe(60_000)

    // Security: rejects shell metacharacters in skill parameters
    const unsafe = await mgr.executeSkillJob(
      'native-screenshot',
      'agent',
      { path: 'out.png; rm -rf /' },
      async () => 'never',
    )
    expect(unsafe.ok).toBe(false)
    expect(unsafe.error).toMatch(/unsafe/i)

    // 11: User preferences survive restart
    await mgr.setUserEnabled('native-screenshot', false)
    mgr.setUserPreferences('native-screenshot', { idleTimeoutMs: 45_000 })
    await mgr.shutdown()

    const { mgr: mgr2 } = makeRuntime(prefsFile, 'low-memory')
    const snap = mgr2.getSnapshot('native-screenshot')!
    expect(snap.preferences.enabled).toBe(false)
    expect(snap.preferences.idleTimeoutMs).toBe(45_000)

    fs.rmSync(tmpDir, { recursive: true, force: true })
  })
})
