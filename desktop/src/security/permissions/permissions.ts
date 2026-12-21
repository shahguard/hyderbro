export type PermissionCapability =
  | 'browser.observe'
  | 'browser.interact'
  | 'skill.record'
  | 'skill.execute'
  | 'social.read'
  | 'social.publish'
  | 'reply.send'

export interface DomainPolicy {
  domain: string
  allowedCapabilities: Set<PermissionCapability>
  requireApprovalFor: Set<PermissionCapability>
}

const DEFAULT_APPROVAL_REQUIRED = new Set<PermissionCapability>([
  'social.publish',
  'reply.send',
])

export class PermissionManager {
  private readonly policies = new Map<string, DomainPolicy>()

  setPolicy(domain: string, allowed: PermissionCapability[], requireApproval: PermissionCapability[] = []) {
    const normalized = domain.toLowerCase()
    this.policies.set(normalized, {
      domain: normalized,
      allowedCapabilities: new Set(allowed),
      requireApprovalFor: new Set([...DEFAULT_APPROVAL_REQUIRED, ...requireApproval]),
    })
  }

  check(
    domain: string,
    capability: PermissionCapability,
  ): { allowed: boolean; requiresApproval: boolean; reason?: string } {
    const normalized = domain.toLowerCase()
    const policy = this.policies.get(normalized)

    if (!policy) {
      // Safe default: allow read-only observation; require approval for publishing/sending
      const readOnly = capability === 'browser.observe' || capability === 'skill.record'
      return {
        allowed: readOnly || capability === 'browser.interact' || capability === 'social.read',
        requiresApproval: DEFAULT_APPROVAL_REQUIRED.has(capability),
      }
    }

    if (!policy.allowedCapabilities.has(capability)) {
      return {
        allowed: false,
        requiresApproval: true,
        reason: `Capability "${capability}" is not permitted on domain "${normalized}".`,
      }
    }

    return {
      allowed: true,
      requiresApproval: policy.requireApprovalFor.has(capability),
    }
  }
}
