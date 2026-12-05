import { browser, expect } from '@wdio/globals'
import { describe, it, after, before } from 'mocha'

// Generic plainInput surface: any plain <input type="text"/"search"/
// "tel"/"url">, not just Excalidraw's own widgets or this plugin's own
// Properties-panel inputs -- tested here directly against a bare
// <input> injected into document.body (same rationale as
// plainTextareaMultilineMovement.e2e.ts: the detector only checks
// activeElement.tagName/type, so it needs no real Obsidian view/leaf
// around it, and a bare injected element is closer to an arbitrary
// unknown surface -- Obsidian's own Quick Switcher/search box, a
// third-party plugin's own search/filter input, etc. -- than reusing
// one specific widget would be).
//
// password is deliberately EXCLUDED (see ELEMENT_SURFACE_DETECTORS'
// own comment): Kill/Copy region would otherwise put a password
// field's own plaintext into the shared kill-ring and the real OS
// clipboard.
describe('plainInput: generic <input> gets the same Emacs commands as plainTextarea', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			// Clear every one of this plugin's own commands' hotkeys first --
			// confirmed live as a real, pre-existing suite-wide hygiene gap
			// (other specs commonly bind real modified hotkeys to these same
			// combos as part of their own fixture setup and don't always
			// reset them afterward): without this, a leaked Ctrl-D binding
			// from an earlier spec can still be baked ahead of this spec's
			// own 'delete-char' binding below and fire instead, since
			// Obsidian's dispatcher stops at the FIRST matching baked
			// hotkey regardless of what else is also bound to the same key.
			for (const id of Object.keys((app as any).commands.commands)) {
				if (id.startsWith('universal-cursor-hotkeys:')) hm.setHotkeys(id, [])
			}
			hm.setHotkeys('universal-cursor-hotkeys:cursor-left', [{ modifiers: ['Ctrl'], key: 'B' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-right', [{ modifiers: ['Ctrl'], key: 'F' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-home', [{ modifiers: ['Ctrl'], key: 'A' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-end', [{ modifiers: ['Ctrl'], key: 'E' }])
			hm.setHotkeys('universal-cursor-hotkeys:delete-char', [{ modifiers: ['Ctrl'], key: 'D' }])
			hm.setHotkeys('universal-cursor-hotkeys:kill-line', [{ modifiers: ['Ctrl'], key: 'K' }])
			hm.setHotkeys('universal-cursor-hotkeys:kill-region', [{ modifiers: ['Ctrl'], key: 'W' }])
			hm.setHotkeys('universal-cursor-hotkeys:yank', [{ modifiers: ['Ctrl'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:set-mark', [{ modifiers: ['Ctrl'], key: ' ' }])
			hm.setHotkeys('universal-cursor-hotkeys:keyboard-quit', [{ modifiers: ['Ctrl'], key: 'G' }])
			hm.bake()
		})
	})

	after(async function () {
		await browser.executeObsidian(() => {
			document.getElementById('uch-diag-input')?.remove()
		})
	})

	async function injectInput(type: string, value: string) {
		await browser.executeObsidian(({ app }, { type2, value2 }) => {
			document.getElementById('uch-diag-input')?.remove()
			const el = document.createElement('input')
			el.type = type2
			el.id = 'uch-diag-input'
			el.value = value2
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(value2.length, value2.length)
			// A programmatic .focus() on a bare injected element (not a
			// real Obsidian view) triggers neither a leaf change nor a
			// real mousedown -- none of markActive's own clearing paths
			// fire for it. Confirmed live as a real cross-spec leak: an
			// earlier spec leaving markActive=true turned this test's own
			// Ctrl-A/Ctrl-F into selection-EXTENDING moves instead of
			// plain caret moves, so delete-char deleted the whole
			// extended range instead of one character. Reset explicitly
			// rather than relying on any ambient clearing mechanism.
			;(app as any).plugins.plugins['universal-cursor-hotkeys'].markActive = false
		}, { type2: type, value2: value })
		await browser.pause(100)
	}

	function state() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-input') as HTMLInputElement
			return { value: el.value, start: el.selectionStart, end: el.selectionEnd, isActive: document.activeElement === el }
		})
	}

	it('(1) Ctrl-B/F/A/E/D move and delete inside a plain text input', async function () {
		await injectInput('text', 'hello world')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-home')
		await expect((await state()).start).toBe(0)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		await expect((await state()).start).toBe(2)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:delete-char')
		await expect((await state()).value).toBe('helo world')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-end')
		await expect((await state()).start).toBe('helo world'.length)
	})

	it('(2) Ctrl-K/W/Y round-trip through the shared kill-ring', async function () {
		await injectInput('text', 'alpha beta')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-home')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')
		await expect((await state()).value).toBe('')

		await injectInput('search', 'target: ')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-end')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect((await state()).value).toBe('target: alpha beta')
	})

	it('(3) Set-mark + Ctrl-F extends a real selection, Ctrl-G clears it', async function () {
		await injectInput('tel', '0312345678')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-home')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		await expect(await state()).toMatchObject({ start: 0, end: 3 })

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		await expect(await state()).toMatchObject({ start: 3, end: 3 })
	})

	it('(4) a password input is left alone -- not matched by plainInput at all', async function () {
		await injectInput('password', 'sekret')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-home')
		// checkCallback found nothing to claim -- the native default
		// action for Ctrl-A in a plain <input> is a no-op (no OS-level
		// "select all"/"home" binding for this combo), so the caret
		// stays exactly where it was focused (native focus puts it at
		// the value's own end), confirming this plugin never touched it.
		await expect(await state()).toMatchObject({ start: 6, end: 6 })
	})
})
