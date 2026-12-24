import { ethers } from 'ethers'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { AccountManager } from './account-manager'

export class SignatureManager {
  constructor(
    private readonly accounts: AccountManager,
    private readonly approvalGate: ApprovalGate,
  ) {}

  requestMessageSignApproval(origin: string, address: string, message: string): string {
    const req = this.approvalGate.requestApproval({
      kind: 'wallet_sign',
      summary: `Sign message from ${origin} with ${address.slice(0, 8)}...`,
      target: origin,
      payloadPreview: { address, messagePreview: message.slice(0, 120) },
    })
    return req.id
  }

  async signMessage(address: string, message: string, approvalId: string): Promise<string> {
    this.approvalGate.assertApproved(approvalId)
    const pk = this.accounts.getSigningPrivateKey(address)
    const wallet = new ethers.Wallet(pk)
    return wallet.signMessage(message)
  }

  async signTransaction(
    address: string,
    tx: ethers.TransactionRequest,
    approvalId: string,
  ): Promise<string> {
    this.approvalGate.assertApproved(approvalId)
    const pk = this.accounts.getSigningPrivateKey(address)
    const wallet = new ethers.Wallet(pk)
    return wallet.signTransaction(tx)
  }
}
