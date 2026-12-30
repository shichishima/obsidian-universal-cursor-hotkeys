import { browser, expect } from '@wdio/globals'
import { describe, it, after, before } from 'mocha'
import { disableVimMode } from '../helpers'

// fix/ctrl-g-suggester-popup-escape: Obsidian's own `[[`/`#`/`![[`/
// slash-command EditorSuggest popup never steals DOM focus from the
// editor -- confirmed live and via decompiling app.asar (it's appended
// to document.body as a sibling of the editor, not an ancestor/
// descendant of it). Previously, Ctrl-G (keyboard-quit) ran against the
// editor underneath instead, leaving the popup open; confirmed live
// before this fix (count stayed 1 after running the command). Fixed by
// detecting any open `.suggestion-container` first and redispatching a
// synthetic Escape on the actually-focused element, which the popup's
// own already-pushed Scope claims and closes -- same confirmed-working
// shape as every other escapeRedispatch call site in this plugin. The
// detection itself is generic (any `.suggestion-container`), so it covers
// every EditorSuggest-family popup, not just `[[` -- confirmed live for
// the wikilink suggester AND the slash-command menu (test (4) below).
describe('Ctrl-G (keyboard-quit) closes an open suggester popup ([[, slash-command, etc.)', function () {
	const createdPaths: string[] = []

	// Defensive, not just a root-cause fix elsewhere: these tests rely on
	// plain Insert-mode typing in a fresh body editor (a literal "[" must
	// insert, not be read as a Vim Normal-mode keystroke) -- found live
	// when an EARLIER leak (every vimXxx.e2e.ts spec calling
	// enableVimMode() with no matching disable, now fixed at its own
	// source too) corrupted this spec purely from suite ordering.
	before(disableVimMode)

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
			// Test (4) enables the "slash-command" core plugin (OFF by
			// default) to exercise the slash-command menu specifically --
			// disable it here unconditionally (not just on the happy path)
			// so a failed assertion in that test can't leak it ON for
			// whatever spec runs next, same lesson as the vimMode leak this
			// spec's own before() hook already guards against.
			const slashCommand = (app as any).internalPlugins.plugins['slash-command']
			if (slashCommand?.enabled) await slashCommand.disable(false)
		}, createdPaths)
	})

	async function suggesterCount() {
		return browser.executeObsidian(() => document.querySelectorAll('.suggestion-container').length)
	}

	// A fixed pause here flaked when this spec ran as part of the full
	// suite (further along, under heavier load) despite passing
	// reliably in isolation -- same class of race already documented in
	// project_e2e_pause_tuning_exittablesmarthome memory. Poll instead
	// of guessing a bigger magic number.
	async function waitForSuggesterCount(expected: number) {
		await browser.waitUntil(async () => (await suggesterCount()) === expected, {
			timeout: 3000, interval: 100,
			timeoutMsg: `suggester count never reached ${expected}`,
		})
	}

	it('(1) in the note body: Ctrl-G closes the popup and returns focus to the editor at the same cursor position', async function () {
		const notePath = 'CtrlGSuggesterBody.md'
		createdPaths.push(notePath)
		await browser.executeObsidian(async ({ app }, path) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:keyboard-quit', [{ modifiers: ['Ctrl'], key: 'G' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath(path)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path, 'body text here\n')
			await app.workspace.getLeaf(true).openFile(file)
		}, notePath)
		await browser.pause(400)

		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.editor.focus()
			view.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.pause(150)

		await browser.keys(['[', '['])
		await waitForSuggesterCount(1)

		await browser.keys(['Control', 'g'])
		await waitForSuggesterCount(0)

		const after = await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return {
				focusInEditor: !!document.activeElement?.closest?.('.cm-content'),
				cursor: view.editor.getCursor(),
			}
		})
		await expect(after.focusInEditor).toBe(true)
		await expect(after.cursor).toEqual({ line: 0, ch: 2 }) // "[[" typed, cursor unmoved by Ctrl-G itself
	})

	it('(2) inside a Live Preview table cell: Ctrl-G closes the popup there too', async function () {
		const notePath = 'CtrlGSuggesterTable.md'
		createdPaths.push(notePath)
		await browser.executeObsidian(async ({ app }, path) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:keyboard-quit', [{ modifiers: ['Ctrl'], key: 'G' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath(path)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path, '| A | B |\n|---|---|\n| cell1 | cell2 |\n')
			await app.workspace.getLeaf(true).openFile(file)
		}, notePath)
		await browser.pause(400)

		const cell = await browser.$('td')
		await cell.click({ x: 2, y: 2 })
		await browser.pause(200)

		await browser.keys(['[', '['])
		await waitForSuggesterCount(1)

		await browser.keys(['Control', 'g'])
		await waitForSuggesterCount(0)
	})

	it('(3) regression: with no suggester open, Ctrl-G still collapses an active selection in the body as before', async function () {
		const notePath = 'CtrlGSuggesterNoPopupRegression.md'
		createdPaths.push(notePath)
		const result = await browser.executeObsidian(async ({ app, obsidian }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:keyboard-quit', [{ modifiers: ['Ctrl'], key: 'G' }])
			hm.setHotkeys('universal-cursor-hotkeys:set-mark', [{ modifiers: ['Ctrl'], key: ' ' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-right', [{ modifiers: ['Ctrl'], key: 'F' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const path = 'CtrlGSuggesterNoPopupRegression.md'
			const existing = app.vault.getFileByPath(path)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path, 'first body line')
			await app.workspace.getLeaf(true).openFile(file)
			await new Promise(r => setTimeout(r, 400))

			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const doc = view.containerEl.ownerDocument
			view.editor.focus()
			view.editor.setCursor({ line: 0, ch: 0 })
			await new Promise(r => setTimeout(r, 80))
			function press(key: string) {
				doc.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }))
			}
			press(' ') // set-mark
			await new Promise(r => setTimeout(r, 100))
			press('f'); press('f'); press('f') // extend selection right by 3
			await new Promise(r => setTimeout(r, 100))
			const beforeSel = view.editor.listSelections()[0]
			press('g') // keyboard-quit
			await new Promise(r => setTimeout(r, 100))
			const afterSel = view.editor.listSelections()[0]
			return {
				beforeCollapsed: beforeSel.anchor.ch === beforeSel.head.ch,
				afterAnchor: afterSel.anchor,
				afterHead: afterSel.head,
			}
		})
		await expect(result.beforeCollapsed).toBe(false)
		await expect(result.afterAnchor).toEqual(result.afterHead)
	})

	it('(4) the slash-command menu: Ctrl-G closes it too (confirmed manually first, then automated here)', async function () {
		const notePath = 'CtrlGSuggesterSlashCommand.md'
		createdPaths.push(notePath)
		await browser.executeObsidian(async ({ app }, path) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:keyboard-quit', [{ modifiers: ['Ctrl'], key: 'G' }])
			hm.bake()
			// "Slash command" is a core plugin, OFF by default -- enable it
			// (without persisting to the vault's own config) so the menu is
			// actually reachable here, same shape Settings -> Core plugins'
			// own toggle uses (`plugin.enable(saveConfig)`).
			const slashCommand = (app as any).internalPlugins.plugins['slash-command']
			if (!slashCommand.enabled) await slashCommand.enable(false)
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath(path)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path, 'body text here\n')
			await app.workspace.getLeaf(true).openFile(file)
		}, notePath)
		await browser.pause(400)

		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.editor.focus()
			view.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.pause(150)

		await browser.keys(['/'])
		await waitForSuggesterCount(1)

		await browser.keys(['Control', 'g'])
		await waitForSuggesterCount(0)

		const after = await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return {
				focusInEditor: !!document.activeElement?.closest?.('.cm-content'),
				cursor: view.editor.getCursor(),
			}
		})
		await expect(after.focusInEditor).toBe(true)
		await expect(after.cursor).toEqual({ line: 0, ch: 1 }) // "/" typed, cursor unmoved by Ctrl-G itself
	})
})
