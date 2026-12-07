import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Bases-native-shortcut-collision investigation (fifth item, found
// while reviewing feat/key-upgrade-evacuation's own scope -- see
// basesSetMarkSelectColumn.e2e.ts / basesHomeEndColumnJump.e2e.ts /
// basesArrowKeyUpgradeSelfCollision.e2e.ts / basesPageUpDownCollision.e2e.ts
// and tests/E2E.md's "Bases native-shortcut collisions" section for
// the others). cursor-top/cursor-bottom had NO basesTableContainer
// cell at all (not even `false`), unlike every other command this
// investigation touched.
//
// Confirmed live via a diagnostic: Bases' own cell-selection-mode
// handler only acts on a BARE key (`!event.metaKey&&!event.ctrlKey`,
// same gate as Home/End/Page Up/Down's own handler, confirmed via
// app.js) -- cursor-top/bottom's own Key Upgrade combo (Meta+Arrow on
// mac, Ctrl+Home/End on Windows) never satisfies that gate, so there
// is no native Bases action to delegate to here at all, unlike every
// other command fixed by this branch. The actual bug was different in
// kind: with no basesTableContainer cell, checkCallback fell through
// to the generic `editor` fallback, whose own `resolveFocusedEditor`
// resolves `app.workspace.activeEditor` when nothing CM6 is focused --
// which, for a Bases table EMBEDDED in a note (`![[some.base]]`),
// resolves to the HOST note's own editor. Pressing the Key Upgrade
// combo while focus was visibly on the Bases table moved the HOST
// note's cursor to the buffer edge -- the same host-corruption bug
// class Page-Up/Down had before ITS OWN fix (see
// basesPageUpDownCollision.e2e.ts test (2)).
//
// Fix: a plain `basesTableContainer: false` cell, same shape as
// Page-Up/Down's own FIRST fix (before evacuation was added for IT).
// This only stops the host-corruption; it does not, and cannot,
// restore any native Bases behavior, since none exists for this
// combo.
describe('Bases table view: cursor-top/bottom no longer corrupts the host note when embedded', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-top', [])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-bottom', [])
			hm.bake()
		})
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	it('Meta-ArrowUp (cursor-top) does not move the HOST note\'s own cursor while focus is on the Bases table', async function () {
		const notePaths = ['BasesTopBottomNote1.md', 'BasesTopBottomNote2.md', 'BasesTopBottomHost.md']
		const basePath = 'BasesTopBottom.base'
		createdPaths.push(...notePaths, basePath)

		await browser.executeObsidian(async ({ app }, { notePaths2, basePath2, hostPath2 }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-top', [{ modifiers: ['Meta'], key: 'ArrowUp' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const p of [...notePaths2, basePath2]) {
				const existing = app.vault.getFileByPath(p)
				if (existing) await app.vault.delete(existing)
			}
			await app.vault.create(notePaths2[0], `---\nmyText: a\n---\nbody1\n`)
			await app.vault.create(notePaths2[1], `---\nmyText: b\n---\nbody2\n`)
			await app.vault.create(basePath2, `filters:\n  file.name.contains("BasesTopBottomNote")\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - myText\n`)
			const hostFile = await app.vault.create(hostPath2, `# host\n\nline2\nline3\n\n![[${basePath2}]]\n`)
			await app.workspace.getLeaf(true).openFile(hostFile)
		}, { notePaths2: notePaths, basePath2: basePath, hostPath2: notePaths[2] })
		await browser.pause(1000)

		const cellEl = await browser.$('.bases-tr:nth-of-type(1) [data-property="note.myText"]')
		await cellEl.click()
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)

		await browser.executeObsidian(({ app }) => {
			const mdView = app.workspace.getLeavesOfType('markdown')[0]?.view as any
			mdView?.editor?.setCursor({ line: 2, ch: 0 })
		})

		await browser.keys(['Meta', 'ArrowUp'])
		await browser.pause(400)

		const hostCursorAfter = await browser.executeObsidian(({ app }) => {
			const mdView = app.workspace.getLeavesOfType('markdown')[0]?.view as any
			return mdView?.editor?.getCursor()
		})
		// Before the fix, this was {line: 0, ch: 0} -- jumpToBufferEdge
		// moved the host body's own cursor to the top, even though real
		// focus was visibly on the Bases table.
		await expect(hostCursorAfter).toEqual({ line: 2, ch: 0 })
	})
})
