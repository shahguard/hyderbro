import type { BalanceService } from './balance-service'
import type { TokenRegistry } from './token-registry'
import type { TokenBalance, WalletNetwork } from './wallet-types'

export class AssetManager {
  constructor(
    private readonly tokens: TokenRegistry,
    private readonly balances: BalanceService,
  ) {}

  async getAccountAssets(address: string, network: WalletNetwork): Promise<TokenBalance[]> {
    const list = this.tokens.listTokens(network.chainId)
    return Promise.all(list.map((t) => this.balances.getBalance(address, network, t)))
  }
}
