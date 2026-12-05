import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Yank-pop (M-y) on a Bases table cell's own text widget. Bases cells
// reuse the EXACT same DOM classes as the Properties panel's own
// text-like value widget (confirmed in basesPropertyEditing.e2e.ts's
// own header comment), and titleYankPop is wired into the SAME
// checkCallback branch titleYank already shares with Properties/
// Bases -- confirmed live here this generalizes correctly, same as
// every other command that already works this way.
describe('Yank-pop (M-y) on a Bases table cell', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	async function openBase(notePath: string, basePath: string, frontmatter: string, order: string[]) {
		createdPaths.push(notePath, basePath)
		await browser.executeObsidian(async ({ app }, { notePath2, basePath2, frontmatter2, order2 }) => {
			const plugin = (app as any).plugins.plugins['universal-cursor-hotkeys']
			plugin.killRing = []
			plugin.killCache = ''
			plugin.yankPopDomState = null
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-home', [{ modifiers: ['Ctrl'], key: 'A' }])
			hm.setHotkeys('universal-cursor-hotkeys:kill-line', [{ modifiers: ['Ctrl'], key: 'K' }])
			hm.setHotkeys('universal-cursor-hotkeys:yank', [{ modifiers: ['Ctrl'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:yank-pop', [{ modifiers: ['Alt'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:undo', [{ modifiers: ['Ctrl'], key: '/' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const p of [notePath2, basePath2]) {
				const existing = app.vault.getFileByPath(p)
				if (existing) await app.vault.delete(existing)
			}
			await app.vault.create(notePath2, frontmatter2)
			const baseContent = `views:\n  - type: table\n    name: Table\n    order:\n${order2.map(o => `      - ${o}`).join('\n')}\n`
			const baseFile = await app.vault.create(basePath2, baseContent)
			await app.workspace.getLeaf(true).openFile(baseFile)
		}, { notePath2: notePath, basePath2: basePath, frontmatter2: frontmatter, order2: order })
		await browser.pause(800)
	}

	async function focusCell(noteStem: string, dataProperty: string) {
		await browser.executeObsidian(({ app }, { noteStem2, prop }) => {
			const leaf = app.workspace.getLeavesOfType('bases')[0]
			const container = leaf?.view?.containerEl as HTMLElement
			const rows = Array.from(container.querySelectorAll('.bases-tr')) as HTMLElement[]
			const myRow = rows.find(r => r.textContent?.includes(noteStem2))
			const cell = myRow?.querySelector(`[data-property="${prop}"]`) as HTMLElement
			const widget = cell?.querySelector('.metadata-input-longtext, input') as HTMLElement
			widget?.focus()
			const sel = widget.ownerDocument.getSelection()!
			const range = widget.ownerDocument.createRange()
			range.selectNodeContents(widget)
			range.collapse(false)
			sel.removeAllRanges()
			sel.addRange(range)
		}, { noteStem2: noteStem, prop: dataProperty })
		await browser.pause(150)
	}

	async function getCellText(noteStem: string, dataProperty: string) {
		return browser.executeObsidian(({ app }, { noteStem2, prop }) => {
			const leaf = app.workspace.getLeavesOfType('bases')[0]
			const container = leaf?.view?.containerEl as HTMLElement
			const rows = Array.from(container.querySelectorAll('.bases-tr')) as HTMLElement[]
			const myRow = rows.find(r => r.textContent?.includes(noteStem2))
			const cell = myRow?.querySelector(`[data-property="${prop}"]`) as HTMLElement
			const widget = cell?.querySelector('.metadata-input-longtext, input') as HTMLElement
			return widget?.textContent ?? (widget as HTMLInputElement)?.value
		}, { noteStem2: noteStem, prop: dataProperty })
	}

	it('M-y cycles through a seeded ring on a Bases cell; one Undo reverts the chain', async function () {
		await openBase('DiagYankPopBases.md', 'DiagYankPopBases.base', `---\nmyText: hello\n---\nbody\n`, ['file.name', 'myText'])
		await browser.executeObsidian(async ({ app }) => {
			const plugin = (app as any).plugins.plugins['universal-cursor-hotkeys']
			plugin.killRing = ['gamma', 'beta']
			plugin.killCache = 'gamma'
			await navigator.clipboard.writeText('gamma')
		})
		await focusCell('DiagYankPopBases', 'note.myText')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await browser.pause(200)
		const afterYank = await getCellText('DiagYankPopBases', 'note.myText')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await browser.pause(200)
		const afterYankPop = await getCellText('DiagYankPopBases', 'note.myText')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await browser.pause(200)
		const afterUndo = await getCellText('DiagYankPopBases', 'note.myText')

		console.log('[DIAG]', JSON.stringify({ afterYank, afterYankPop, afterUndo }))
		await expect(afterYank).toBe('hellogamma')
		await expect(afterYankPop).toBe('hellobeta')
		await expect(afterUndo).toBe('hello')
	})
})
