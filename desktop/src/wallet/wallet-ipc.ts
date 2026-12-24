import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { ethers } from 'ethers'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { QuantumSwapService } from './quantumswap/quantumswap-service'
import type { WalletManager } from './wallet-manager'
import type { WalletToken } from './wallet-types'

export function registerWalletIpc(
  ipcMain: IpcMain,
  assertTrustedSender: (event: IpcMainInvokeEvent) => void,
  walletManager: WalletManager,
  quantumSwap: QuantumSwapService,
  approvalGate: ApprovalGate,
): void {
  ipcMain.handle('wallet:status', (e) => {
    assertTrustedSender(e)
    return walletManager.getStatus()
  })
  ipcMain.handle('wallet:create', (e, password: string, accountName?: string) => {
    assertTrustedSender(e)
    return walletManager.createWallet(password, accountName)
  })
  ipcMain.handle('wallet:recover', (e, mnemonic: string, password: string, accountName?: string) => {
    assertTrustedSender(e)
    return walletManager.recoverWallet(mnemonic, password, accountName)
  })
  ipcMain.handle('wallet:unlock', (e, password: string) => {
    assertTrustedSender(e)
    return { unlocked: walletManager.unlock(password) }
  })
  ipcMain.handle('wallet:lock', (e) => {
    assertTrustedSender(e)
    walletManager.lock()
    return { locked: true }
  })
  ipcMain.handle('wallet:set-lock-timeout', (e, minutes: number) => {
    assertTrustedSender(e)
    walletManager.setLockTimeoutMinutes(Number(minutes))
    return walletManager.getStatus()
  })
  ipcMain.handle('wallet:create-account', (e, name?: string) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.createHdAccount(name)
    walletManager.saveMeta()
    return acc
  })
  ipcMain.handle('wallet:select-account', (e, id: string) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.selectAccount(id)
    walletManager.saveMeta()
    return acc
  })
  ipcMain.handle('wallet:rename-account', (e, id: string, name: string) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.renameAccount(id, name)
    walletManager.saveMeta()
    return acc
  })
  ipcMain.handle('wallet:import-key', (e, privateKey: string, name?: string) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.importPrivateKey(privateKey, name)
    walletManager.saveMeta()
    return acc
  })
  ipcMain.handle('wallet:select-network', (e, chainId: number) => {
    assertTrustedSender(e)
    const net = walletManager.networks.selectNetwork(Number(chainId))
    walletManager.saveMeta()
    return net
  })
  ipcMain.handle('wallet:assets', async (e) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.getActiveAccount()
    if (!acc) return []
    return walletManager.assets.getAccountAssets(acc.address, walletManager.networks.getActiveNetwork())
  })
  ipcMain.handle('wallet:add-token', (e, token: WalletToken) => {
    assertTrustedSender(e)
    return walletManager.tokens.addToken(token)
  })
  ipcMain.handle('wallet:simulate-tx', async (e, to: string, amountEth: string, data?: string) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.getActiveAccount()
    if (!acc) return { ok: false, error: 'No active account' }
    const valueWei = ethers.parseEther(amountEth || '0').toString()
    return walletManager.transactions.simulate(
      { from: acc.address, to, valueWei, data },
      walletManager.networks.getActiveNetwork(),
    )
  })
  ipcMain.handle('wallet:prepare-send', async (e, to: string, amountEth: string, data?: string) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.getActiveAccount()
    if (!acc) throw new Error('No active wallet account.')
    const valueWei = ethers.parseEther(amountEth || '0').toString()
    return walletManager.transactions.prepareAndRequestApproval({
      from: acc.address,
      to,
      valueWei,
      data,
      network: walletManager.networks.getActiveNetwork(),
      kind: 'send',
      summary: `Send ${amountEth} ${walletManager.networks.getActiveNetwork().symbol} to ${to}`,
    })
  })
  ipcMain.handle('wallet:execute-tx', async (e, txId: string, approvalId: string, decision: 'approved' | 'rejected') => {
    assertTrustedSender(e)
    approvalGate.decide(approvalId, decision)
    if (decision === 'rejected') {
      const rec = walletManager.activity.get(txId)
      if (rec) {
        rec.status = 'rejected'
        walletManager.activity.update(rec)
      }
      return { rejected: true }
    }
    return walletManager.transactions.signAndSend(txId, approvalId, walletManager.networks.getActiveNetwork(), true)
  })
  ipcMain.handle('wallet:activity', (e) => {
    assertTrustedSender(e)
    const acc = walletManager.accounts.getActiveAccount()
    return walletManager.activity.list(acc?.address)
  })
  ipcMain.handle('wallet:verify-receipt', async (e, txId: string) => {
    assertTrustedSender(e)
    return walletManager.transactions.verifyReceipt(txId, walletManager.networks.getActiveNetwork())
  })
  ipcMain.handle('wallet:dapp-connect-request', (e, origin: string) => {
    assertTrustedSender(e)
    return walletManager.permissions.requestPermission({
      origin,
      method: 'eth_requestAccounts',
      summary: `Connect GlassFlow Wallet to ${origin}`,
      payloadPreview: { origin, chainId: walletManager.networks.getActiveNetwork().chainId },
    })
  })
  ipcMain.handle('wallet:dapp-decide', (e, reqId: string, decision: 'approved' | 'rejected') => {
    assertTrustedSender(e)
    const decided = walletManager.permissions.decide(reqId, decision)
    if (decision === 'approved') {
      const acc = walletManager.accounts.getActiveAccount()
      if (acc) {
        walletManager.dapps.connect(decided.origin, [acc.address], walletManager.networks.getActiveNetwork().chainId)
      }
    }
    return decided
  })
  ipcMain.handle('wallet:dapp-disconnect', (e, origin: string) => {
    assertTrustedSender(e)
    return walletManager.dapps.disconnect(origin)
  })
  ipcMain.handle('quantumswap:pools', (e, chainId?: number) => {
    assertTrustedSender(e)
    return quantumSwap.listPools(chainId ?? walletManager.networks.getActiveNetwork().chainId)
  })
  ipcMain.handle('quantumswap:quote', (e, tokenIn: string, tokenOut: string, amountIn: number, slippageBps?: number) => {
    assertTrustedSender(e)
    return quantumSwap.quoteSwap({
      chainId: walletManager.networks.getActiveNetwork().chainId,
      tokenIn,
      tokenOut,
      amountIn: Number(amountIn),
      slippageBps: slippageBps ?? 50,
    })
  })
}
