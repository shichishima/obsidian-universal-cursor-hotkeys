import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Regression coverage for isLivePreviewMode()'s own Canvas-awareness fix
// (feat/canvas-active-editor-step0): before it, isLivePreviewMode() was
// getActiveViewOfType(MarkdownView)-based and permanently false inside a
// Canvas text card (no MarkdownView exists there at all), so Ctrl-N from
// just above a table fell through to plain execPreservingGoalColumn
// ('goDown') and jumped clean over the whole table instead of landing in
// its first cell -- the exact symptom this test reproduces.
//
// A Canvas text card's content renders inside a same-origin sandboxed
// <iframe class="embed-iframe is-controlled"> (confirmed live,
// project_canvas_step0_implementation) -- the outer document's own
// activeElement is just the <iframe> tag the whole time anything inside it
// has focus, so this drives everything through canvas.createTextNode's own
// node API instead of simulating mouse clicks (wdio can't reliably land
// real clicks inside a Canvas node, confirmed in that same investigation).
// `focus: true` on createTextNode already calls attach()/render()/
// selectOnly()/startEditing() for us, landing a real CM6 editor with real
// focus synchronously -- no polling needed (unlike the file-node case in
// canvasFileNodeNavigation.e2e.ts, which needs an extra attach()/render()
// step of its own).
//
// Content layout (0-indexed lines inside the text node, matching the same
// blank-line-above-table convention as MultiCursorTableCrossing.md -- a
// table needs a blank line before it for Obsidian's own markdown parser to
// recognize it as a table at all):
//   0: foo
//   1: (blank)
//   2: | a | b |
//   3: | --- | --- |
//   4: | c | d |
//   5: (blank)
//   6: bar
const CONTENT = 'foo\n\n| a | b |\n| --- | --- |\n| c | d |\n\nbar'

describe('Canvas text card: Ctrl-N table entry (Live Preview detection)', function () {
	after(async function () {
		await browser.executeObsidian(async ({ app }) => {
			app.workspace.getLeavesOfType('canvas').forEach(leaf => leaf.detach())
			const file = app.vault.getFileByPath('CanvasTextCardTableCrossing.canvas')
			if (file) await app.vault.delete(file)
		})
	})

	it('Ctrl-N from the blank line above the table lands inside its header row, not past it', async function () {
		const hm = await browser.executeObsidian(async ({ app }) => {
			const hm2 = (app as any).hotkeyManager
			hm2.setHotkeys('universal-cursor-hotkeys:cursor-down', [{ modifiers: ['Ctrl'], key: 'N' }])
			hm2.bake()
			app.workspace.getLeavesOfType('canvas').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath('CanvasTextCardTableCrossing.canvas')
			if (existing) await app.vault.delete(existing)
			const canvasFile = await app.vault.create('CanvasTextCardTableCrossing.canvas', JSON.stringify({ nodes: [], edges: [] }))
			await app.workspace.getLeaf(true).openFile(canvasFile)
			return true
		})
		await expect(hm).toBe(true)

		const nodeId = await browser.executeObsidian(({ app }, content) => {
			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.createTextNode({ pos: { x: 0, y: 0 }, text: content, focus: true })
			return node.id as string
		}, CONTENT)

		// createTextNode's own focus:true path mounts a real editor
		// synchronously (confirmed live in this branch's own diagnostics),
		// but the iframe's own layout still needs a moment to settle before
		// a keypress reliably lands.
		await browser.pause(300)

		await browser.executeObsidian(({ app }, id) => {
			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.nodes.get(id)
			node.child.editor.setCursor({ line: 1, ch: 0 }) // the blank line directly above the table
		}, nodeId)

		await browser.executeObsidian(({ app }, id) => {
			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.nodes.get(id)
			const cm = node.child.editor.cm
			;(cm.contentDOM as HTMLElement).dispatchEvent(
				new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true }),
			)
		}, nodeId)

		// Entering a table cell swaps in a separate inner CM6 view -- same
		// settle margin already used for this elsewhere in the suite (see
		// waitForInTableCell in helpers.ts); Canvas has no extra delay of
		// its own here, confirmed live.
		let state = { line: -1, inTableCell: false }
		await browser.waitUntil(async () => {
			state = await browser.executeObsidian(({ app }, id) => {
				const leaf = app.workspace.getLeavesOfType('canvas')[0]
				const canvas = (leaf.view as any).canvas
				const node = canvas.nodes.get(id)
				const editor = node.child.editor
				return { line: editor.getCursor().line, inTableCell: !!(editor as any).inTableCell }
			}, nodeId)
			return state.inTableCell
		}, { timeout: 2000, interval: 100, timeoutMsg: 'inTableCell never became true' }).catch(() => {})

		await expect(state.inTableCell).toBe(true)
		await expect(state.line).toBe(2) // the table's own header row, not "bar" (line 6)
	})
})
