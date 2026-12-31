import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// New "Region expansion" Key Upgrade (bare ArrowLeft/ArrowRight →
// cursor-left/cursor-right, KEY_UPGRADE_DEFS in settings.ts), mirroring the
// existing bare Up/Down Key Upgrade's own shape. Unlike Up/Down, bare Left/
// Right has no independent native-gap-fixing value of its own (confirmed
// live before deciding to ship this: native arrow keys already cross table
// cell/row boundaries and exit the table cleanly) -- its only real benefit
// is that a plain Shift+Arrow text selection already silently arms
// markActive, so once bare Left/Right is ALSO bound to cursor-left/
// cursor-right, a subsequent plain (non-Shift) press EXTENDS that
// selection instead of collapsing it -- the same "region expansion"
// interaction the existing Up/Down Key Upgrade already has
// (moveCursorUp/Down's own markActive branch). This is just exposing
// moveCursorLeft/Right's own pre-existing identical branch via a
// bare-key binding, no command-logic change needed.
//
// Bases' own self-collision evacuation for bare Left/Right (cursor-left/
// cursor-right's basesTableContainer cell redispatching through
// redispatchWithEvacuation) already has dedicated, passing coverage in
// basesArrowKeyUpgradeSelfCollision.e2e.ts (fixed 2026-12-07, predates this
// Key Upgrade's own Settings UI exposure) -- not duplicated here.
describe('Key Upgrade: bare ArrowLeft/ArrowRight ("Region expansion")', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	async function openNote(path: string, content: string) {
		createdPaths.push(path)
		await browser.executeObsidian(async ({ app }, { path2, content2 }) => {
			const hm = (app as any).hotkeyManager
			// Mirrors the "Region expansion" Key Upgrade being ON: cursor-
			// left/right get BOTH the Ctrl-B/F hotkey AND the bare
			// ArrowLeft/Right one, exactly as Key Upgrades actually assigns
			// them (see KEY_UPGRADE_DEFS in settings.ts).
			hm.setHotkeys('universal-cursor-hotkeys:cursor-left', [
				{ modifiers: ['Ctrl'], key: 'B' },
				{ modifiers: [], key: 'ArrowLeft' },
			])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-right', [
				{ modifiers: ['Ctrl'], key: 'F' },
				{ modifiers: [], key: 'ArrowRight' },
			])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath(path2)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path2, content2)
			await app.workspace.getLeaf(true).openFile(file)
		}, { path2: path, content2: content })
		await browser.pause(400)
	}

	async function state() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return {
				sel: view.editor.getSelection(),
				cursor: view.editor.getCursor(),
				markActive: (app as any).plugins.plugins['universal-cursor-hotkeys'].markActive,
			}
		})
	}

	it('(1) Shift+ArrowLeft arms the mark, then bare ArrowLeft EXTENDS the selection instead of collapsing it', async function () {
		await openNote('KeyUpgradeBareLeft.md', 'hello world')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.editor.setCursor({ line: 0, ch: 11 })
			view.editor.focus()
		})
		await browser.pause(150)

		await browser.keys(['Shift', 'ArrowLeft'])
		await browser.keys(['Shift', 'ArrowLeft'])
		await browser.pause(150)
		const afterShift = await state()
		await expect(afterShift.markActive).toBe(true)
		await expect(afterShift.sel).toEqual('ld')

		await browser.keys(['ArrowLeft']) // bare, no Shift
		await browser.pause(150)
		const afterBare = await state()
		await expect(afterBare.sel).toEqual('rld') // extended, not collapsed
	})

	it('(2) Shift+ArrowRight arms the mark, then bare ArrowRight EXTENDS the selection instead of collapsing it', async function () {
		await openNote('KeyUpgradeBareRight.md', 'hello world')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.editor.setCursor({ line: 0, ch: 0 })
			view.editor.focus()
		})
		await browser.pause(150)

		await browser.keys(['Shift', 'ArrowRight'])
		await browser.keys(['Shift', 'ArrowRight'])
		await browser.pause(150)
		const afterShift = await state()
		await expect(afterShift.markActive).toBe(true)
		await expect(afterShift.sel).toEqual('he')

		await browser.keys(['ArrowRight']) // bare, no Shift
		await browser.pause(150)
		const afterBare = await state()
		await expect(afterBare.sel).toEqual('hel') // extended, not collapsed
	})

	it('(3) regression: with no active mark, bare ArrowLeft/Right just moves the cursor normally (no unwanted selection)', async function () {
		await openNote('KeyUpgradeBareNoMark.md', 'hello world')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.editor.setCursor({ line: 0, ch: 5 })
			view.editor.focus()
		})
		await browser.pause(150)

		await browser.keys(['ArrowRight'])
		await browser.pause(150)
		let s = await state()
		await expect(s.sel).toEqual('')
		await expect(s.cursor).toEqual({ line: 0, ch: 6 })

		await browser.keys(['ArrowLeft'])
		await browser.keys(['ArrowLeft'])
		await browser.pause(150)
		s = await state()
		await expect(s.sel).toEqual('')
		await expect(s.cursor).toEqual({ line: 0, ch: 4 })
	})
})
