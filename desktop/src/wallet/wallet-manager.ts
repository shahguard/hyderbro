import fs from 'node:fs'
import path from 'node:path'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { AuditLogger } from '../security/audit/audit-log'
import { AccountManager } from './account-manager'
import { AssetManager } from './asset-manager'
import { BalanceService } from './balance-service'
import { DAppConnectionManager } from './dapp-connection-manager'
import { GasEstimator } from './gas-estimator'
import { KeyVault } from './key-vault'
import { NetworkManager } from './network-manager'
import { NonceManager } from './nonce-manager'
import { SeedPhraseManager } from './seed-phrase-manager'
import { SignatureManager } from './signature-manager'
import { TokenRegistry } from './token-registry'
import { TransactionManager } from './transaction-manager'
import { WalletActivityManager } from './wallet-activity-manager'
import { WalletBackupManager } from './wallet-backup-manager'
import { WalletPermissionManager } from './wallet-permission-manager'
import type { WalletAccount } from './wallet-types'

interface PersistedWalletMeta {
  accounts: WalletAccount[]
  activeAccountId: string | null
  activeChainId: number
  lockTimeoutMinutes: number
}

export class WalletManager {
  readonly vault: KeyVault
  readonly seeds = new SeedPhraseManager()
  readonly accounts: AccountManager
  readonly networks = new NetworkManager()
  readonly tokens = new TokenRegistry()
  readonly balances = new BalanceService()
  readonly assets: AssetManager
  readonly nonces = new NonceManager()
  readonly gas = new GasEstimator()
  readonly signatures: SignatureManager
  readonly activity: WalletActivityManager
  readonly transactions: TransactionManager
  readonly dapps = new DAppConnectionManager()
  readonly permissions: WalletPermissionManager
  readonly backup: WalletBackupManager

  private lockTimeoutMinutes = 15
  private lockTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly walletDir: string,
    private readonly approvalGate: ApprovalGate,
    private readonly audit?: AuditLogger,
  ) {
    this.vault = new KeyVault(path.join(walletDir, 'vault.enc.json'))
    this.accounts = new AccountManager(this.vault, this.seeds)
    this.assets = new AssetManager(this.tokens, this.balances)
    this.signatures = new SignatureManager(this.accounts, approvalGate)
    this.activity = new WalletActivityManager(path.join(walletDir, 'activity.json'))
    this.transactions = new TransactionManager(
      this.signatures,
      this.nonces,
      this.gas,
      this.activity,
      approvalGate,
    )
    this.permissions = new WalletPermissionManager(this.dapps)
    this.backup = new WalletBackupManager(this.vault)
    this.loadMeta()
  }

  createWallet(password: string, accountName = 'Account 1'): {
    mnemonic: string
    account: WalletAccount
  } {
    const mnemonic = this.seeds.generateMnemonic()
    this.vault.initializeNew(password, { mnemonic, importedKeys: {} })
    this.accounts.seed([], null)
    const account = this.accounts.createHdAccount(accountName)
    this.saveMeta()
    this.resetLockTimer()
    this.audit?.record({
      actor: 'user',
      action: 'wallet.created',
      target: account.address,
      outcome: 'succeeded',
      severity: 'info',
    })
    return { mnemonic, account }
  }

  recoverWallet(mnemonic: string, password: string, accountName = 'Recovered 1'): WalletAccount {
    if (!this.seeds.isValidMnemonic(mnemonic)) {
      throw new Error('Invalid BIP-39 recovery seed phrase.')
    }
    this.vault.initializeNew(password, { mnemonic: mnemonic.trim(), importedKeys: {} })
    this.accounts.seed([], null)
    const account = this.accounts.createHdAccount(accountName)
    this.saveMeta()
    this.resetLockTimer()
    this.audit?.record({
      actor: 'user',
      action: 'wallet.recovered',
      target: account.address,
      outcome: 'succeeded',
      severity: 'info',
    })
    return account
  }

  unlock(password: string): boolean {
    const ok = this.vault.unlock(password)
    if (ok) {
      this.resetLockTimer()
      this.audit?.record({
        actor: 'user',
        action: 'wallet.unlocked',
        target: 'vault',
        outcome: 'succeeded',
        severity: 'info',
      })
    }
    return ok
  }

  lock(): void {
    this.vault.lock()
    if (this.lockTimer) {
      clearTimeout(this.lockTimer)
      this.lockTimer = null
    }
  }

  setLockTimeoutMinutes(minutes: number): void {
    this.lockTimeoutMinutes = Math.max(1, Math.min(120, Math.round(minutes)))
    this.saveMeta()
    if (this.vault.isUnlocked()) this.resetLockTimer()
  }

  getStatus() {
    const activeAccount = this.accounts.getActiveAccount()
    const activeNetwork = this.networks.getActiveNetwork()
    return {
      initialized: this.vault.isInitialized(),
      unlocked: this.vault.isUnlocked(),
      activeAccount,
      accounts: this.accounts.listAccounts(),
      activeNetwork,
      networks: this.networks.listNetworks(),
      lockTimeoutMinutes: this.lockTimeoutMinutes,
      connectedDApps: this.dapps.listConnections(),
    }
  }

  saveMeta(): void {
    try {
      fs.mkdirSync(this.walletDir, { recursive: true })
      const meta: PersistedWalletMeta = {
        accounts: this.accounts.listAccounts(),
        activeAccountId: this.accounts.getActiveAccount()?.id ?? null,
        activeChainId: this.networks.getActiveNetwork().chainId,
        lockTimeoutMinutes: this.lockTimeoutMinutes,
      }
      fs.writeFileSync(path.join(this.walletDir, 'wallet-meta.json'), JSON.stringify(meta, null, 2), 'utf8')
    } catch {}
  }

  private loadMeta(): void {
    const p = path.join(this.walletDir, 'wallet-meta.json')
    if (!fs.existsSync(p)) return
    try {
      const meta = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<PersistedWalletMeta>
      if (Array.isArray(meta.accounts)) {
        this.accounts.seed(meta.accounts, meta.activeAccountId ?? null)
      }
      if (typeof meta.activeChainId === 'number') {
        try { this.networks.selectNetwork(meta.activeChainId) } catch {}
      }
      if (typeof meta.lockTimeoutMinutes === 'number') {
        this.lockTimeoutMinutes = meta.lockTimeoutMinutes
      }
    } catch {}
  }

  private resetLockTimer(): void {
    if (this.lockTimer) clearTimeout(this.lockTimer)
    this.lockTimer = setTimeout(() => this.lock(), this.lockTimeoutMinutes * 60_000)
    this.lockTimer.unref?.()
  }
}
