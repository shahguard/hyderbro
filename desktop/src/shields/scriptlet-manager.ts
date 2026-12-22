export interface CuratedScriptlet {
  name: string
  buildScript: (args: string[]) => string
}

const BUILTIN_SCRIPTLETS: Record<string, CuratedScriptlet> = {
  'noop-func': {
    name: 'noop-func',
    buildScript: ([prop]) => {
      if (!prop || !/^[a-zA-Z0-9_.]+$/.test(prop)) return ''
      return `(() => { try { const parts = ${JSON.stringify(prop)}.split('.'); let o = window; for (let i = 0; i < parts.length - 1; i++) { o = o?.[parts[i]]; } if (o) o[parts[parts.length - 1]] = function() {}; } catch {} })()`
    },
  },
  'abort-on-property-read': {
    name: 'abort-on-property-read',
    buildScript: ([prop]) => {
      if (!prop || !/^[a-zA-Z0-9_]+$/.test(prop)) return ''
      return `(() => { try { Object.defineProperty(window, ${JSON.stringify(prop)}, { get() { throw new ReferenceError('Blocked by GlassFlow Shields'); }, configurable: true }); } catch {} })()`
    },
  },
}

export class ScriptletManager {
  getSupportedScriptlets(): string[] {
    return Object.keys(BUILTIN_SCRIPTLETS)
  }

  buildScriptlet(name: string, args: string[]): string | null {
    const entry = BUILTIN_SCRIPTLETS[name]
    if (!entry) return null
    const code = entry.buildScript(args)
    return code || null
  }
}
