import { browser, expect } from '@wdio/globals'
import { describe, it, afterEach } from 'mocha'
import { waitForInTableCell } from '../helpers'

// M-y (Yank-pop), CM6 (body/table-cell) only for now -- title/property
// not yet supported, see project_upcoming_tasks memory. Each M-y press
// calls the plain `undo` command (@codemirror/commands) to remove the
// PREVIOUS yank/yank-pop's own transaction entirely, then dispatches a
// completely ordinary fresh insert of the next kill-ring entry --
// confirmed live via a throwaway diagnostic (not committed) that
// undoDepth stays at exactly 1 throughout an arbitrarily long chain,
// so one real Ctrl-Z after the whole chain reverts it in a single step
// with the pre-yank selection restored, and Redo lands on the final
// M-y step -- using CM6's own already-trusted undo machinery, not a
// custom merge of this plugin's own (an earlier Transaction.
// addToHistory.of(false)-based design was tried and confirmed BROKEN
// this same way: it cleared undoDepth to 0 instead of merging).
//
// Each test creates its own fresh note (every one of these destroys
// its own content via Kill-line/Yank/Undo/Redo, so a shared static
// fixture reused across several `it` blocks would leak mutated state
// between them the way a first pass at this file, reusing one static
// fixture, confirmed live).
describe('Yank-pop (M-y)', function () {
	const createdPaths: string[] = []

	afterEach(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			for (const p of paths) {
				const file = app.vault.getFileByPath(p)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
		createdPaths.length = 0
	})

	async function openNote(path: string, content: string) {
		createdPaths.push(path)
		await browser.executeObsidian(async ({ app }, { path2, content2 }) => {
			const existing = app.vault.getFileByPath(path2)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path2, content2)
			await app.workspace.getLeaf(true).openFile(file)
		}, { path2: path, content2: content })
		await browser.pause(300)
	}

	function getLine(line: number) {
		return browser.executeObsidian(({ app, obsidian }, l) =>
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.getLine(l), line)
	}

	it('(1) single cursor: cycles backward through 3 separately-killed lines; one real Undo reverts the whole chain, Redo restores the final step', async function () {
		await openNote('YankPop1.md', 'alpha\nbeta\ngamma\ntarget: \n')

		// 3 separate (non-chaining) Kill-lines -- cursor-down in between
		// breaks isKillChaining, so each becomes its own ring entry
		// instead of merging into one.
		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // kills "alpha"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // kills "beta"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // kills "gamma"
		// ring is now ["gamma", "beta", "alpha"]

		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 3, ch: 'target: '.length })
		})

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await getLine(3)).toBe('target: gamma')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await getLine(3)).toBe('target: beta')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await getLine(3)).toBe('target: alpha')

		// One real Undo reverts the WHOLE 3-step M-y chain in a single
		// press, back to the pre-yank line -- not just the last M-y step.
		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await expect(await getLine(3)).toBe('target: ')

		// Redo lands on the FINAL M-y state ("alpha"), not an intermediate one.
		await browser.executeObsidianCommand('universal-cursor-hotkeys:redo')
		await expect(await getLine(3)).toBe('target: alpha')
	})

	it('(2) M-y with no preceding yank is a safe no-op', async function () {
		await openNote('YankPop2.md', 'target: \n')
		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 0, ch: 'target: '.length })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await getLine(0)).toBe('target: ')
	})

	it('(3) an intervening cursor move between Yank and M-y breaks the chain (M-y becomes a no-op)', async function () {
		await openNote('YankPop3.md', 'alpha\nbeta\ntarget: \n')
		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')

		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 2, ch: 'target: '.length })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		// Intervening move: yankPopState tracks actual document content
		// and selection (not raw CM6 state-object identity -- confirmed
		// live that identity alone false-invalidates on ANY unrelated
		// transaction a reactive third-party plugin might dispatch after
		// an edit, see this field's own comment), so this needs a move
		// that actually leaves the selection somewhere ELSE -- a round
		// trip back to the exact same position wouldn't invalidate it.
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-left')

		const before = await getLine(2)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await getLine(2)).toBe(before)
	})

	it('(3b) an unrelated no-op transaction from another plugin does NOT break the chain', async function () {
		// Regression test for a real-world report: yankPopState originally
		// compared CM6 state-OBJECT identity, which another installed
		// plugin's own decoration/effect-only transaction (dispatched
		// right after any edit, changing neither document text nor
		// selection) still invalidated, breaking M-y on the very first
		// press every time. Simulates exactly that here with a dispatch
		// carrying no changes and no selection change at all.
		await openNote('YankPop3b.md', 'alpha\nbeta\ntarget: \n')
		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')

		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 2, ch: 'target: '.length })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await getLine(2)).toBe('target: beta') // ring[0], most recently killed
		await browser.executeObsidian(({ app, obsidian }) => {
			const { Transaction } = require('@codemirror/state')
			const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor as any
			editor.cm.dispatch({ annotations: Transaction.userEvent.of('other-plugin.decoration') })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await getLine(2)).toBe('target: alpha') // ring[1] -- the chain was NOT broken
	})

	it('(4) multi-cursor: 2 cursors cycle independently, one Undo reverts both in one step', async function () {
		await openNote('YankPop4.md', 'alpha\nbeta\none two\nthree four\n')

		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // "alpha"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // "beta"
		// ring is ["beta", "alpha"]

		await browser.executeObsidian(({ app, obsidian }) => {
			const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor
			editor.setSelections([
				{ anchor: { line: 2, ch: 7 } }, // end of "one two"
				{ anchor: { line: 3, ch: 10 } }, // end of "three four"
			])
		})

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank') // inserts "beta" at both
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop') // -> "alpha" at both

		const afterMy = await browser.executeObsidian(({ app, obsidian }) => {
			const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor
			return [editor.getLine(2), editor.getLine(3)]
		})
		await expect(afterMy).toEqual(['one twoalpha', 'three fouralpha'])

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		const afterUndo = await browser.executeObsidian(({ app, obsidian }) => {
			const editor = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor
			return [editor.getLine(2), editor.getLine(3)]
		})
		await expect(afterUndo).toEqual(['one two', 'three four'])
	})

	it('(5) table cell: cycles through the shared kill-ring inside the inner view, one Undo reverts the whole chain', async function () {
		await openNote('YankPop5.md', 'beta\ntarget: \n\n| x | y |\n| --- | --- |\n| one | two |\n')

		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // "beta"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // "target: "
		// ring is ["target: ", "beta"]

		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 2, ch: 0 }) // blank line right above the table
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down') // -> header row, "x" cell
		await waitForInTableCell(true, 5000)
		await browser.executeObsidian(() => new Promise<void>(resolve => {
			requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
		}))
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const inner = (view.editor as any).activeCM
			inner.dispatch({ selection: { anchor: inner.state.doc.length } })
		})

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank') // "target: "
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop') // -> "beta"

		const afterMy = await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return (view.editor as any).activeCM.state.doc.toString()
		})
		await expect(afterMy).toBe('xbeta')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		const afterUndo = await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return (view.editor as any).activeCM.state.doc.toString()
		})
		await expect(afterUndo).toBe('x')
	})

	it('(6) regression: Yank-pop clears an active Set-mark selection, same as Yank', async function () {
		// Yank-pop replaces text the exact same way Yank does, but its own
		// yankPopOuter originally never cleared markActive the way yank()
		// does -- found while brushing up the docs, confirmed live via a
		// throwaway diagnostic that the mark stayed armed (stale) even
		// though the text underneath had already changed.
		await openNote('YankPop6.md', 'alpha\nbeta\ntarget: \n')
		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 0, ch: 0 })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')

		await browser.executeObsidian(({ app, obsidian }) => {
			app.workspace.getActiveViewOfType(obsidian.MarkdownView)!.editor.setCursor({ line: 2, ch: 'target: '.length })
		})
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		// Set-mark doesn't move the cursor/selection at all, so the
		// yank-pop chain (tracked via doc text + selection) stays valid.
		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await expect(await browser.executeObsidian(({ app }) =>
			(app as any).plugins.plugins['universal-cursor-hotkeys'].markActive)).toBe(true)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await browser.executeObsidian(({ app }) =>
			(app as any).plugins.plugins['universal-cursor-hotkeys'].markActive)).toBe(false)
	})
})
