import { describe, expect, it } from 'vitest'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { PermissionManager } from '../../src/security/permissions/permissions'
import { SecretVault } from '../../src/security/secret-vault/secret-vault'
import { isLocalPrivilegedUrl, isTrustedShellOrigin, validateNavigationUrl } from '../../src/url-validator'

describe('Security — URL Validation, Approval Gate, Vault, Permissions & Audit', () => {
  it('blocks dangerous schemes and local privileged hosts', () => {
    expect(validateNavigationUrl('javascript:alert(1)').ok).toBe(false)
    expect(validateNavigationUrl('file:///C:/Windows/win.ini').ok).toBe(false)
    expect(validateNavigationUrl('https://example.com').ok).toBe(true)
    expect(isLocalPrivilegedUrl('http://localhost:3000')).toBe(true)
    expect(isLocalPrivilegedUrl('http://127.0.0.1:8080')).toBe(true)
    expect(isLocalPrivilegedUrl('https://x.com')).toBe(false)
    expect(isTrustedShellOrigin('file:///D:/app/renderer/index.html')).toBe(true)
    expect(isTrustedShellOrigin('https://evil.com')).toBe(false)
  })

  it('enforces ApprovalGate before publishing or sending and logs audit trail', () => {
    const audit = new AuditLogger()
    const gate = new ApprovalGate(audit)

    const req = gate.requestApproval({
      kind: 'social_publish',
      summary: 'Publish post to X',
      target: 'x:@demo',
      payloadPreview: { text: 'Hello world' },
    })

    expect(() => gate.assertApproved(req.id)).toThrow(/not approved/i)
    gate.decide(req.id, 'approved', 'Looks good')
    expect(gate.assertApproved(req.id).status).toBe('approved')
    expect(audit.list().length).toBeGreaterThanOrEqual(3)
  })

  it('encrypts and decrypts secrets in SecretVault', () => {
    const vault = new SecretVault()
    vault.setSecret('x_oauth_token', 'super-secret-token-123')
    expect(vault.hasSecret('x_oauth_token')).toBe(true)
    expect(vault.getSecret('x_oauth_token')).toBe('super-secret-token-123')
    vault.deleteSecret('x_oauth_token')
    expect(vault.getSecret('x_oauth_token')).toBeNull()
  })

  it('enforces domain permission policies', () => {
    const perms = new PermissionManager()
    expect(perms.check('example.com', 'social.publish').requiresApproval).toBe(true)
    perms.setPolicy('internal.example.com', ['browser.observe'])
    expect(perms.check('internal.example.com', 'browser.observe').allowed).toBe(true)
    expect(perms.check('internal.example.com', 'browser.interact').allowed).toBe(false)
  })
})
