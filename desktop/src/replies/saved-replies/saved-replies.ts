import crypto from 'node:crypto'

export interface SavedReplyTemplate {
  id: string
  title: string
  category: string
  body: string
  variables: string[]
  createdAt: string
}

export class SavedRepliesStore {
  private readonly templates = new Map<string, SavedReplyTemplate>()

  addTemplate(input: { title: string; category: string; body: string }): SavedReplyTemplate {
    const vars = Array.from(new Set(Array.from(input.body.matchAll(/\{\{(\w+)\}\}/g)).map((m) => m[1])))
    const tpl: SavedReplyTemplate = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      category: input.category.trim(),
      body: input.body,
      variables: vars,
      createdAt: new Date().toISOString(),
    }
    this.templates.set(tpl.id, tpl)
    return { ...tpl }
  }

  listTemplates(category?: string): SavedReplyTemplate[] {
    const all = Array.from(this.templates.values()).map((t) => ({ ...t }))
    return category ? all.filter((t) => t.category.toLowerCase() === category.toLowerCase()) : all
  }

  renderTemplate(id: string, vars: Record<string, string>): string {
    const tpl = this.templates.get(id)
    if (!tpl) throw new Error(`Saved reply template not found: ${id}`)
    return tpl.body.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => vars[key] ?? `{{${key}}}`)
  }
}
