import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// `markActive` (Set-mark's own armed state) had exactly 4 clearing
// paths before this fix: 'active-leaf-change' (leaf granularity, too
// coarse for a focus change WITHIN one leaf), CM6's own
// updateListener (only fires for a real CM6 transaction),
// Escape/Backspace/Delete/kill-command keydowns, and this plugin's own
// command handlers. None of these fire when the user exits
// Excalidraw's own text-edit `<textarea>` with a plain mouse click
// elsewhere on the canvas (same leaf, no CM6 transaction, no keydown
// at all) -- confirmed live as a real, reproducible gap: Set-mark
// armed inside the textarea stayed armed after clicking away, so the
// next Ctrl-B/F/N/P would silently extend a stale region from wherever
// the canvas click happened to land focus. Fixed by also clearing
// markActive unconditionally on every `mousedown`, the same
// "intervening action" precedent already used for Backspace/Delete.
// Escape already worked before this fix (it already went through the
// existing passive keydown listener) -- kept here as a same-shape
// control case, not because it needed fixing.
describe('Excalidraw: Set-mark armed inside the text-edit widget clears on exit', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			app.workspace.getLeavesOfType('excalidraw').forEach((leaf: any) => leaf.detach())
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	async function openFreshDrawing() {
		const activeFilePath = await browser.executeObsidian(async ({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:set-mark', [{ modifiers: ['Ctrl'], key: ' ' }])
			hm.bake()
			await (app as any).commands.executeCommandById('obsidian-excalidraw-plugin:excalidraw-autocreate')
			return app.workspace.getActiveFile()?.path ?? null
		})
		if (activeFilePath) createdPaths.push(activeFilePath)
		await browser.pause(2000)
		// Dismiss "Welcome to Excalidraw" if present.
		await browser.keys(['Escape'])
		await browser.pause(300)
	}

	function clickToolbarButton(testId: string) {
		return browser.executeObsidian(({ app }, testId2) => {
			const leaf = app.workspace.getLeavesOfType('excalidraw')[0]
			const containerEl = (leaf?.view as any)?.containerEl as HTMLElement
			const btn = containerEl.querySelector(`[data-testid="${testId2}"]`) as HTMLElement
			btn.click()
		}, testId)
	}

	async function interactiveCanvasRect() {
		return browser.executeObsidian(({ app }) => {
			const leaf = app.workspace.getLeavesOfType('excalidraw')[0]
			const containerEl = (leaf?.view as any)?.containerEl as HTMLElement
			const canvas = containerEl.querySelector('canvas.excalidraw__canvas.interactive') as HTMLCanvasElement
			const r = canvas.getBoundingClientRect()
			return { x: r.x, y: r.y, width: r.width, height: r.height }
		})
	}

	function activeElementTag() {
		return browser.executeObsidian(({ app }) => {
			const active = (app.workspace.getLeavesOfType('excalidraw')[0]?.view as any)?.containerEl?.ownerDocument.activeElement as HTMLElement
			return active?.tagName
		})
	}

	function readMarkActive() {
		return browser.executeObsidian(({ app }) => (app as any).plugins.plugins['universal-cursor-hotkeys'].markActive)
	}

	async function enterTextEdit(offsetX: number, text: string) {
		await clickToolbarButton('toolbar-text')
		await browser.pause(300)
		const rect = await interactiveCanvasRect()
		await browser.performActions([{
			type: 'pointer', id: 'mouse1', parameters: { pointerType: 'mouse' },
			actions: [
				{ type: 'pointerMove', duration: 0, x: Math.round(rect.x + offsetX), y: Math.round(rect.y + 100) },
				{ type: 'pointerDown', button: 0 },
				{ type: 'pause', duration: 50 },
				{ type: 'pointerUp', button: 0 },
			],
		}])
		await browser.releaseActions()
		await browser.pause(600)
		await browser.keys(text.split(''))
		await browser.pause(150)
	}

	it('(1) a real Escape exiting the textarea clears markActive (control case)', async function () {
		await openFreshDrawing()
		await enterTextEdit(100, 'hello')
		await expect(await activeElementTag()).toBe('TEXTAREA')

		await browser.keys(['Control', ' '])
		await browser.pause(150)
		await expect(await readMarkActive()).toBe(true)

		await browser.keys(['Escape'])
		await browser.pause(300)
		await expect(await activeElementTag()).not.toBe('TEXTAREA')
		await expect(await readMarkActive()).toBe(false)
	})

	it('(2) clicking elsewhere on the canvas (no Escape) also clears markActive', async function () {
		await enterTextEdit(300, 'world')
		await expect(await activeElementTag()).toBe('TEXTAREA')

		await browser.keys(['Control', ' '])
		await browser.pause(150)
		await expect(await readMarkActive()).toBe(true)

		const rect = await interactiveCanvasRect()
		await browser.performActions([{
			type: 'pointer', id: 'mouse1', parameters: { pointerType: 'mouse' },
			actions: [
				{ type: 'pointerMove', duration: 0, x: Math.round(rect.x + rect.width - 50), y: Math.round(rect.y + rect.height - 50) },
				{ type: 'pointerDown', button: 0 },
				{ type: 'pause', duration: 50 },
				{ type: 'pointerUp', button: 0 },
			],
		}])
		await browser.releaseActions()
		await browser.pause(400)

		await expect(await activeElementTag()).not.toBe('TEXTAREA')
		await expect(await readMarkActive()).toBe(false)
	})
})
