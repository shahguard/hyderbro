import type { SettingsService } from '../../settings/settings-service'

export type SidebarMode = 'on' | 'autohide' | 'off'

export interface MenuFeatureAvailability {
  tor: { available: false; reason: string }
  wallet: { available: false; reason: string }
  vpn: { available: false; reason: string }
  privateWindow: { available: true; note: string }
}

export class BrowserMenuService {
  private readonly siteZoom = new Map<string, number>()

  constructor(private readonly settingsService?: SettingsService) {}

  getSidebarMode(): SidebarMode {
    return this.settingsService?.getAll().appearance.sidebarMode ?? 'off'
  }

  setSidebarMode(mode: SidebarMode): SidebarMode {
    if (this.settingsService) {
      const cur = this.settingsService.getAll()
      this.settingsService.update({
        appearance: { ...cur.appearance, sidebarMode: mode },
        glassflowAi: { ...cur.glassflowAi, sidebarDefaultOpen: mode === 'on' },
      })
    }
    return mode
  }

  clampZoomPercent(pct: number): number {
    return Math.min(300, Math.max(25, Math.round(pct)))
  }

  computeZoomFactor(currentFactor: number, action: 'in' | 'out' | 'reset' | number, host?: string): number {
    const curPct = Math.round((currentFactor || 1) * 100)
    let nextPct = curPct
    if (action === 'in') nextPct = curPct + 10
    else if (action === 'out') nextPct = curPct - 10
    else if (action === 'reset') nextPct = Math.round((this.settingsService?.getAll().appearance.defaultZoom ?? 1) * 100)
    else if (typeof action === 'number') nextPct = action
    const clamped = this.clampZoomPercent(nextPct)
    const factor = Number((clamped / 100).toFixed(2))
    if (host) this.siteZoom.set(host, factor)
    return factor
  }

  getSiteZoomFactor(host: string): number {
    return this.siteZoom.get(host) ?? (this.settingsService?.getAll().appearance.defaultZoom ?? 1)
  }

  hasActiveDownloads(downloads: Array<{ status: string }>): boolean {
    return downloads.some(
      (d) => d.status === 'in_progress' || d.status === 'approved' || d.status === 'pending_approval',
    )
  }

  getFeatureAvailability(): MenuFeatureAvailability {
    return {
      tor: { available: false, reason: 'No Tor daemon or Tor network routing is integrated in GlassFlow.' },
      wallet: { available: false, reason: 'Web3 wallet is disabled and not installed in this build.' },
      vpn: { available: false, reason: 'No VPN tunnel service is integrated in GlassFlow.' },
      privateWindow: {
        available: true,
        note: 'Uses an isolated non-persistent Electron session (not Tor-routed or anonymous).',
      },
    }
  }
}
