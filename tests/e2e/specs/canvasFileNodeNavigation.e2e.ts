import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Regression coverage for feat/canvas-active-editor-step0's second and
// third commits: a Canvas file-node (a whole note embedded as a card)
// renders its ENTIRE content -- title, Properties panel, AND body -- inside
// one same-origin sandboxed <iframe class="embed-iframe is-controlled">
// (confirmed live, project_canvas_step0_implementation). With no
// MarkdownView ever existing for it, every function that used to read
// view?.containerEl/view.editor directly (title<->body escape, the full
// Properties panel's own heading<->rows<->Add-button navigation, and
// getFirstBodyLine's frontmatter-position lookup) silently no-opped until
// each was given a container/editor fallback. This drives the full
// round-trip chain through all of them in one test:
//
//   title -> (Ctrl-N) -> Properties heading -> (Ctrl-N) -> property row
//     -> (Ctrl-N, native fallback) -> Add-button -> (Ctrl-N) -> body
//   body -> (Ctrl-P) -> Add-button -> (Ctrl-P) -> property row
//     -> (Ctrl-P, native fallback) -> heading -> (Ctrl-P) -> title
//
// Entry is via canvas.createFileNode()+startEditing() (the real Canvas
// node API, not a simulated double-click -- wdio can't reliably land real
// clicks inside a Canvas node's own iframe, confirmed in the same
// investigation this branch came out of). Unlike createTextNode, this
// needs an explicit attach()+render() before startEditing() actually does
// anything (confirmed live: calling startEditing() right after
// createFileNode() alone silently no-ops, no error, no child instantiated)
// -- see openFileNodeCanvas below.
//
// Only ONE property row exists in this fixture on purpose: with just one
// row, native ArrowUp/ArrowDown from it always lands on the
// heading/Add-button respectively (there's no sibling row to land on
// instead), so this test's Ctrl-N/P sequence has exactly one correct next
// stop at every step -- no branching to account for.
describe('Canvas file-node: title <-> Properties panel <-> body round trip', function () {
	// Short filename on purpose -- the inline title wraps to a second visual
	// line inside a Canvas file-node's own (comparatively narrow) card
	// width, and titleMoveLineOrEscapeToBody's own "move within a wrapped
	// title first" behavior (shared with the non-Canvas title, correct and
	// unrelated to this fix) would otherwise swallow the very first Ctrl-N
	// press below instead of escaping to the Properties heading.
	const notePath = 'CFN.md'
	const canvasPath = 'CanvasFileNodeNavigation.canvas'

	after(async function () {
		await browser.executeObsidian(async ({ app }, { notePath2, canvasPath2 }) => {
			app.workspace.getLeavesOfType('canvas').forEach(leaf => leaf.detach())
			const f1 = app.vault.getFileByPath(canvasPath2)
			if (f1) await app.vault.delete(f1)
			const f2 = app.vault.getFileByPath(notePath2)
			if (f2) await app.vault.delete(f2)
		}, { notePath2: notePath, canvasPath2: canvasPath })
	})

	async function openFileNodeCanvas(): Promise<string> {
		const nodeId = await browser.executeObsidian(async ({ app }, { notePath2, canvasPath2 }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-down', [{ modifiers: ['Ctrl'], key: 'N' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-up', [{ modifiers: ['Ctrl'], key: 'P' }])
			hm.bake()
			app.workspace.getLeavesOfType('canvas').forEach(leaf => leaf.detach())
			const existingNote = app.vault.getFileByPath(notePath2)
			if (existingNote) await app.vault.delete(existingNote)
			const note = await app.vault.create(notePath2, `---\nfoo: bar\n---\nbody line one\nbody line two`)
			const existingCanvas = app.vault.getFileByPath(canvasPath2)
			if (existingCanvas) await app.vault.delete(existingCanvas)
			const canvasFile = await app.vault.create(canvasPath2, JSON.stringify({ nodes: [], edges: [] }))
			await app.workspace.getLeaf(true).openFile(canvasFile)

			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.createFileNode({ pos: { x: 0, y: 0 }, file: note, focus: true })
			node.attach()
			node.render()
			node.startEditing()
			return node.id as string
		}, { notePath2: notePath, canvasPath2: canvasPath })

		await browser.waitUntil(async () => {
			return browser.executeObsidian(({ app }, id) => {
				const leaf = app.workspace.getLeavesOfType('canvas')[0]
				const canvas = (leaf.view as any).canvas
				return !!canvas.nodes.get(id)?.child?.editor
			}, nodeId)
		}, { timeout: 3000, interval: 100, timeoutMsg: 'canvas file-node embed never mounted an editor' })
		await browser.pause(300) // let the freshly-mounted embed's own layout settle

		return nodeId
	}

	// Mirrors titleCrossingShort.e2e.ts's own pressCtrl/readState pair, but
	// scoped to a Canvas file-node's child embed (no MarkdownView exists to
	// read view.containerEl/view.editor from).
	async function pressCtrl(nodeId: string, on: 'title' | 'heading' | 'row' | 'addButton' | 'body', key: string) {
		await browser.executeObsidian(({ app }, { id, on2, key2 }) => {
			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.nodes.get(id)
			// A Canvas file-node's title/Properties panel/body all share
			// editor.cm.dom's own document -- same scope main.ts's own
			// Canvas fallback uses (view?.containerEl ?? editor.cm.dom.
			// ownerDocument) wherever no MarkdownView exists to read
			// view.containerEl from.
			const doc = node.child.editor.cm.dom.ownerDocument
			let target: HTMLElement | null
			switch (on2) {
				case 'title': target = doc.querySelector(".inline-title[contenteditable='true']"); break
				case 'heading': target = doc.querySelector('.metadata-properties-heading'); break
				case 'row': target = doc.querySelector('.metadata-property'); break
				case 'addButton': target = doc.querySelector('.metadata-add-button'); break
				case 'body': target = node.child.editor.cm.contentDOM; break
			}
			if (!target) throw new Error(`pressCtrl: no element found for "${on2}"`)
			target.dispatchEvent(new KeyboardEvent('keydown', { key: key2, ctrlKey: true, bubbles: true, cancelable: true }))
		}, { id: nodeId, on2: on, key2: key })
		// Same settle margin as titleCrossingShort.e2e.ts's own pressCtrl --
		// real keyboard dispatch + Scope push/pop settles asynchronously.
		await browser.pause(150)
	}

	async function readFocusState(nodeId: string) {
		return browser.executeObsidian(({ app }, id) => {
			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.nodes.get(id)
			const doc = node.child.editor.cm.dom.ownerDocument
			const active = doc.activeElement
			const title = doc.querySelector(".inline-title[contenteditable='true']")
			const heading = doc.querySelector('.metadata-properties-heading')
			const addButton = doc.querySelector('.metadata-add-button')
			const row = doc.querySelector('.metadata-property')
			const cmContent = node.child.editor.cm.contentDOM as HTMLElement
			return {
				isTitle: active === title,
				isHeading: active === heading,
				isRow: active === row,
				isAddButton: active === addButton,
				isBody: active === cmContent || cmContent.contains(active),
				bodyCursor: node.child.editor.getCursor(),
			}
		}, nodeId)
	}

	it('Ctrl-N walks title -> heading -> row -> Add-button -> body', async function () {
		const nodeId = await openFileNodeCanvas()

		await browser.executeObsidian(({ app }, id) => {
			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.nodes.get(id)
			const doc = node.child.editor.cm.dom.ownerDocument
			const title = doc.querySelector(".inline-title[contenteditable='true']") as HTMLElement
			title.focus()
		}, nodeId)
		await browser.pause(150)
		await expect((await readFocusState(nodeId)).isTitle).toBe(true)

		await pressCtrl(nodeId, 'title', 'n')
		await expect((await readFocusState(nodeId)).isHeading).toBe(true)

		await pressCtrl(nodeId, 'heading', 'n')
		await expect((await readFocusState(nodeId)).isRow).toBe(true)

		await pressCtrl(nodeId, 'row', 'n') // native ArrowDown fallback: only row -> Add-button
		await expect((await readFocusState(nodeId)).isAddButton).toBe(true)

		await pressCtrl(nodeId, 'addButton', 'n')
		const afterBody = await readFocusState(nodeId)
		await expect(afterBody.isBody).toBe(true)
		// Frontmatter delimiters are real document lines (0: "---", 1: "foo:
		// bar", 2: "---"), so the body's own first line is absolute line 3,
		// not 0 -- matches getFirstBodyLine(editor)'s own frontmatterPosition
		// lookup.
		await expect(afterBody.bodyCursor).toEqual({ line: 3, ch: 0 })
	})

	it('Ctrl-P walks body -> Add-button -> row -> heading -> title', async function () {
		const nodeId = await openFileNodeCanvas()

		await browser.executeObsidian(({ app }, id) => {
			const leaf = app.workspace.getLeavesOfType('canvas')[0]
			const canvas = (leaf.view as any).canvas
			const node = canvas.nodes.get(id)
			node.child.editor.focus()
			// Absolute line 3 is the body's own real first line (frontmatter
			// delimiters occupy lines 0-2) -- moveCursorUpImpl's escape-to-
			// Properties branch is gated on cursor.line === firstBodyLine
			// exactly, so this has to land there precisely to exercise it.
			node.child.editor.setCursor({ line: 3, ch: 0 })
		}, nodeId)
		await browser.pause(150)
		await expect((await readFocusState(nodeId)).isBody).toBe(true)

		await pressCtrl(nodeId, 'body', 'p')
		await expect((await readFocusState(nodeId)).isAddButton).toBe(true)

		await pressCtrl(nodeId, 'addButton', 'p')
		await expect((await readFocusState(nodeId)).isRow).toBe(true)

		await pressCtrl(nodeId, 'row', 'p') // native ArrowUp fallback: only row -> heading
		await expect((await readFocusState(nodeId)).isHeading).toBe(true)

		await pressCtrl(nodeId, 'heading', 'p')
		await expect((await readFocusState(nodeId)).isTitle).toBe(true)
	})
})
