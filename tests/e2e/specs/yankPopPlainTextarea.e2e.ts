import { browser, expect } from '@wdio/globals'
import { describe, it, before, after } from 'mocha'

// Yank-pop (M-y) for a generic plainTextarea/plainInput (any third-
// party plugin's own <textarea>/<input>, e.g. Excalidraw) -- these two
// surfaces were never wired up when yank-pop itself was first built
// (see propertyKeyYankPop's own comment in src/main.ts), even though
// 'yank' (Ctrl-Y) already covered them. Fixed by generalizing
// propertyKeyYankPop from HTMLInputElement to TextEditableElement
// (+ a stripNewlines flag, same shape as propertyKeyYank) and by
// extending captureYankPopDomState's own instanceOf check to include
// HTMLTextAreaElement -- it previously only recognized HTMLInputElement
// and would have fallen into the Selection-API branch for a <textarea>
// (wrong: a <textarea>'s own selection isn't exposed via
// document.getSelection(), and its textContent doesn't track .value).
//
// Undo/Redo are a separate, not-yet-wired gap for these two surfaces
// (see project_plaintextarea_plaininput_generalization_backlog memory)
// -- this file doesn't exercise a real Undo after an M-y chain the way
// yankPopTitleProperty.e2e.ts does, on purpose.
describe('Yank-pop (M-y) for plainTextarea / plainInput', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:yank', [{ modifiers: ['Ctrl'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:yank-pop', [{ modifiers: ['Alt'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:set-mark', [{ modifiers: ['Ctrl'], key: ' ' }])
			hm.bake()
		})
	})

	after(async function () {
		await browser.executeObsidian(() => {
			document.getElementById('uch-diag-textarea')?.remove()
			document.getElementById('uch-diag-input')?.remove()
		})
	})

	function seedKillRing(ring: string[]) {
		return browser.executeObsidian(({ app }, ring2) => {
			const plugin = (app as any).plugins.plugins['universal-cursor-hotkeys']
			plugin.isKillChaining = false
			plugin.markActive = false
			plugin.killRing = ring2
			plugin.killCache = ring2[0]
			plugin.yankPopDomState = null
			return navigator.clipboard.writeText(ring2[0])
		}, ring)
	}

	async function injectTextarea(value: string) {
		await browser.executeObsidian(({ app }, value2) => {
			document.getElementById('uch-diag-textarea')?.remove()
			const el = document.createElement('textarea')
			el.id = 'uch-diag-textarea'
			el.value = value2
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(value2.length, value2.length)
		}, value)
	}

	async function injectInput(value: string) {
		await browser.executeObsidian(({ app }, value2) => {
			document.getElementById('uch-diag-input')?.remove()
			const el = document.createElement('input')
			el.type = 'text'
			el.id = 'uch-diag-input'
			el.value = value2
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(value2.length, value2.length)
		}, value)
	}

	function textareaValue() {
		return browser.executeObsidian(() => (document.getElementById('uch-diag-textarea') as HTMLTextAreaElement).value)
	}
	function inputValue() {
		return browser.executeObsidian(() => (document.getElementById('uch-diag-input') as HTMLInputElement).value)
	}
	function markActive() {
		return browser.executeObsidian(({ app }) => (app as any).plugins.plugins['universal-cursor-hotkeys'].markActive)
	}

	it('(1) plainTextarea: M-y cycles backward through a seeded ring, embedded newlines intact', async function () {
		await injectTextarea('base')
		await seedKillRing(['two\nlines', 'one'])

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await textareaValue()).toEqual('basetwo\nlines')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await textareaValue()).toEqual('baseone')
	})

	it('(2) plainInput: same M-y chain, newlines stripped (single-line surface)', async function () {
		await injectInput('base')
		await seedKillRing(['two', 'one\nwith a newline'])

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await inputValue()).toEqual('basetwo')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await inputValue()).toEqual('baseonewith a newline')
	})

	it('(3) M-y with no preceding Yank is a safe no-op', async function () {
		await injectTextarea('base')
		await seedKillRing(['x'])
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await textareaValue()).toEqual('base')
	})

	it('(4) regression: plainTextarea M-y clears an active Set-mark selection, same as Yank', async function () {
		await injectTextarea('base')
		await seedKillRing(['two', 'one'])

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await expect(await markActive()).toBe(true)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await markActive()).toBe(false)
	})

	it('(5) regression: plainInput M-y clears an active Set-mark selection, same as Yank', async function () {
		await injectInput('base')
		await seedKillRing(['two', 'one'])

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await expect(await markActive()).toBe(true)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await markActive()).toBe(false)
	})
})
