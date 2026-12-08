import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Found while reviewing feat/key-upgrade-evacuation's own scope, after it
// shipped (see basesTopBottomHostFallthrough.e2e.ts for the Table-view
// counterpart this one extends). A fresh decompile confirmed Bases has 3
// OTHER view types beyond Table -- Cards (`.bases-cards-container`), List
// (`.bases-list-container`), Kanban (`.bases-kanban-container`) -- all
// sharing the same `tabIndex:0` direct-focus treatment as
// `.bases-table-container`, but none of them wired into this plugin's
// `basesTableContainer` surface at all (its own selector only matches the
// Table container). Confirmed via app.js that these 3 views' own container
// keydown listeners only handle Ctrl-Z/Ctrl-Shift-Z (undo/redo) -- none of
// them reserve Home/End/Page Up/Down/Arrows/Ctrl-Space the way Table's own
// does, so there's no native action to delegate to here, unlike Table.
//
// But since no surface matched these 3 containers at all, a Key Upgrade
// pressed while focused there fell through to the generic `editor`
// fallback, reproducing the exact same host-note-cursor-corruption bug
// class cursor-top/bottom had on the Table container before its own fix --
// confirmed live via a diagnostic, red before the fix (host cursor jumped
// to buffer edge for all 3 view types), green after (a new
// `basesNonTableContainer` surface, `false` cell on every command that
// already reaches `basesTableContainer`).
describe('Bases Cards/List/Kanban views: cursor-top no longer corrupts the host note when embedded', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-top', [])
			hm.bake()
		})
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	for (const viewType of ['cards', 'list', 'kanban']) {
		it(`Meta-ArrowUp (cursor-top) does not move the HOST note's own cursor while focus is on the Bases ${viewType} view`, async function () {
			const notePaths = [`BasesNonTable${viewType}Note1.md`, `BasesNonTable${viewType}Note2.md`, `BasesNonTable${viewType}Host.md`]
			const basePath = `BasesNonTable${viewType}.base`
			createdPaths.push(...notePaths, basePath)

			await browser.executeObsidian(async ({ app }, { notePaths2, basePath2, hostPath2, viewType2 }) => {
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
				await app.vault.create(basePath2, `filters:\n  file.name.contains("BasesNonTable${viewType2}Note")\nviews:\n  - type: ${viewType2}\n    name: View\n    order:\n      - file.name\n      - myText\n`)
				const hostFile = await app.vault.create(hostPath2, `# host\n\nline2\nline3\n\n![[${basePath2}]]\n`)
				await app.workspace.getLeaf(true).openFile(hostFile)
			}, { notePaths2: notePaths, basePath2: basePath, hostPath2: notePaths[2], viewType2: viewType })
			await browser.pause(1200)

			await browser.executeObsidian((_, sel) => {
				(document.querySelector(sel) as HTMLElement | null)?.focus()
			}, `.bases-${viewType}-container`)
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
			// Before the fix, this was {line: 0, ch: 0} for every one of
			// these 3 view types -- the generic editor fallback moved the
			// host body's own cursor to the top, even though real focus was
			// visibly on the Bases view's own container.
			await expect(hostCursorAfter).toEqual({ line: 2, ch: 0 })
		})
	}
})
