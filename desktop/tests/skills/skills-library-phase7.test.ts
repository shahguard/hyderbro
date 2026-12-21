import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { WorkflowRecorder } from '../../src/skills/recorder/recorder'
import { SkillManager } from '../../src/skills/skill-manager'
import { normalizeRecordedWorkflow } from '../../src/skills/skill-normalizer'
import { validateSkillSteps } from '../../src/skills/skill-validator'
import { SkillVersionStore } from '../../src/skills/skill-version-store'

describe('Phase 7 — Automation Skills Library, Editing & Versioning', () => {
  it('persists skills from normalized recordings, edits steps, saves versions, and restores previous versions', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-saved-skills-'))
    const audit = new AuditLogger()
    const gate = new ApprovalGate(audit)
    const store = new SkillVersionStore(tmpDir)
    const manager = new SkillManager(store, gate, audit)

    const rec = new WorkflowRecorder()
    rec.start('LinkedIn AI Topics')
    rec.recordStep({ kind: 'navigate', url: 'https://www.linkedin.com/pulse/topics/home/' })
    rec.recordStep({
      kind: 'click',
      url: 'https://www.linkedin.com/pulse/topics/home/',
      target: { role: 'link', name: 'Artificial Intelligence' },
    })
    const draft = normalizeRecordedWorkflow(rec.stop()!)

    const saved = manager.createFromDraft(draft, 'Collect AI topics', true)
    expect(saved.currentVersion).toBe(1)
    expect(saved.steps).toHaveLength(2)

    // Edit step 2 (disable) and save v2
    const edited = manager.updateSteps(saved.id, [
      saved.steps[0],
      { ...saved.steps[1], enabled: false },
    ], 'user')
    expect(edited.steps[1].enabled).toBe(false)

    const v2 = manager.saveNewVersion(saved.id, 'Disabled click for dry-run')
    expect(v2.currentVersion).toBe(2)
    expect(v2.versions).toHaveLength(2)

    // Restore v1
    const restored = manager.restoreVersion(saved.id, 1)
    expect(restored.steps[1].enabled).toBe(true)

    // Reload from disk in a fresh store
    const store2 = new SkillVersionStore(tmpDir)
    const loaded = store2.get(saved.id)
    expect(loaded?.name).toBe('LinkedIn AI Topics')
    expect(loaded?.versions).toHaveLength(2)

    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('prevents AI from silently modifying approved skills and rejects unsafe Navigate steps', () => {
    const audit = new AuditLogger()
    const gate = new ApprovalGate(audit)
    const manager = new SkillManager(new SkillVersionStore(), gate, audit)

    const rec = new WorkflowRecorder()
    rec.start('Approved Flow')
    rec.recordStep({ kind: 'navigate', url: 'https://example.com' })
    const saved = manager.createFromDraft(normalizeRecordedWorkflow(rec.stop()!), 'Approved', true)

    // AI cannot silently overwrite approved skill
    expect(() =>
      manager.updateSteps(saved.id, saved.steps, 'agent'),
    ).toThrow(/Approval required/i)

    const pending = gate.listPending()
    expect(pending).toHaveLength(1)
    gate.decide(pending[0].id, 'approved')

    // With explicit approvalId, update succeeds
    const updated = manager.updateSteps(saved.id, saved.steps, 'agent', pending[0].id)
    expect(updated.steps).toHaveLength(1)

    // Validator rejects javascript: URLs
    const badSteps = validateSkillSteps([
      {
        id: '1',
        order: 1,
        action: 'Navigate',
        target: 'javascript:alert(1)',
        condition: 'ready',
        expectedResult: 'loaded',
        enabled: true,
      },
    ])
    expect(badSteps.valid).toBe(false)
  })
})
