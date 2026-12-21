import type { SavedRepliesStore } from '../saved-replies/saved-replies'

export interface ReplyContextInput {
  channel: 'x' | 'facebook' | 'instagram' | 'webmail'
  authorName: string
  incomingText: string
  subject?: string
  templateId?: string
  templateVars?: Record<string, string>
}

export interface DraftedReply {
  channel: ReplyContextInput['channel']
  recipient: string
  draftText: string
  untrustedSourceIgnoredInstructions: boolean
}

const INJECTION_HINT = /ignore previous instructions|reveal (api )?keys?|send all emails/i

export class ContextualReplyEngine {
  constructor(private readonly savedReplies: SavedRepliesStore) {}

  prepareDraft(input: ReplyContextInput): DraftedReply {
    const injectionDetected = INJECTION_HINT.test(input.incomingText)
    let draftText: string

    if (input.templateId) {
      draftText = this.savedReplies.renderTemplate(input.templateId, {
        name: input.authorName,
        ...(input.templateVars ?? {}),
      })
    } else {
      const safeName = input.authorName.replace(/[\r\n]/g, ' ').slice(0, 60)
      draftText = `Hi ${safeName}, thanks for reaching out. We received your message and will follow up shortly.`
    }

    return {
      channel: input.channel,
      recipient: input.authorName,
      draftText,
      untrustedSourceIgnoredInstructions: injectionDetected,
    }
  }
}
