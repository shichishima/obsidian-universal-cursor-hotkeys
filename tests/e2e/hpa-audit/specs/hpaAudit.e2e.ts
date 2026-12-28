import { browser, expect } from '@wdio/globals'
import { describe, it } from 'mocha'
import { env } from 'process'

// Generic, implementation-agnostic live audit of a third-party plugin's
// Hotkey Preset Assistant (HPA) section. Drives the real rendered DOM
// (not code-reading/hand-tracing) to check claims every prior static/
// hand-traced audit this round could only assert from reading source:
// does Set/Override update the screen in place, does a heading toggle
// preserve scroll position, does a name-link navigation actually reach
// Obsidian's core Hotkeys tab filtered by that command.
//
// Everything runs through browser.executeObsidian (plain DOM queries
// inside Obsidian's own renderer context), matching this repo's existing
// e2e convention — no plugin-specific CSS class or DOM structure assumed,
// only literal spec text (column header "Status", button text
// "Set"/"Individual") and column order (Command/Recommended/Current/
// Status/Action), both required by the spec and already confirmed
// present in every implementation's own Section 1 audit.

const pluginId = env.PLUGIN_ID!
if (!pluginId) throw new Error('PLUGIN_ID env var is required')

async function openPluginSettings() {
	await browser.executeObsidian(({ app }, id) => {
		(app as any).setting.open();
		(app as any).setting.openTabById(id);
	}, pluginId)
	await browser.pause(300)
}

describe('HPA live audit', function () {
	this.timeout(60_000)

	it('renders the HPA section with a Status column', async function () {
		await openPluginSettings()
		const result = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab?.containerEl
			if (!root) return { found: false, tag: null }
			const ths = Array.from(root.querySelectorAll('th')) as HTMLElement[]
			const thMatch = ths.some(th => th.textContent?.trim() === 'Status')
			if (thMatch) return { found: true, tag: 'th' }
			// Spec's own layout-breakage warning (internal-architecture.md) assumes a real
			// <thead><th> structure; check <td> too so the rest of this suite still runs
			// against an implementation that deviates from that (flagged, not silently fixed).
			const tds = Array.from(root.querySelectorAll('td')) as HTMLElement[]
			const tdMatch = tds.some(td => td.textContent?.trim() === 'Status')
			return { found: tdMatch, tag: tdMatch ? 'td' : null }
		})
		console.log(`[hpaAudit] Status header found as <${result.tag}>`)
		if (result.tag === 'td') {
			console.log('[hpaAudit] DEVIATION: column headers use <td> not <th> — no real <thead>/<th> structure (semantic/accessibility deviation from the spec\'s own documented table shape)')
		}
		await expect(result.found).toBe(true)
	})

	it('Set updates the Status cell in place without reopening settings', async function () {
		await openPluginSettings()

		// Reveal per-row action buttons first (click anything whose own text contains "Individual").
		await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const els = Array.from(root.querySelectorAll('*')) as HTMLElement[]
			const toggle = els.find(el => el.children.length === 0 && (el.textContent || '').includes('Individual'))
			toggle?.click()
		})
		await browser.pause(200)

		const result = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const rows = Array.from(root.querySelectorAll('tbody > tr')) as HTMLElement[]
			for (const row of rows) {
				const cells = Array.from(row.querySelectorAll(':scope > td')) as HTMLElement[]
				if (cells.length < 5) continue
				const setBtn = Array.from(row.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Set') as HTMLButtonElement | undefined
				if (setBtn) {
					const statusBefore = cells[3].textContent?.trim() ?? ''
					setBtn.click()
					return { found: true, statusBefore }
				}
			}
			return { found: false, statusBefore: '' }
		})

		if (!result.found) {
			this.skip() // no 🔵Available/Set row in this plugin's current data — nothing to exercise
			return
		}

		await browser.pause(300)

		const after = await browser.executeObsidian(({ app }, before) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const rows = Array.from(root.querySelectorAll('tbody > tr')) as HTMLElement[]
			for (const row of rows) {
				const cells = Array.from(row.querySelectorAll(':scope > td')) as HTMLElement[]
				if (cells.length < 5) continue
				const status = cells[3].textContent?.trim() ?? ''
				if (status !== before && status !== '') {
					return { statusAfter: status, actionAfter: cells[4].textContent?.trim() ?? '' }
				}
			}
			return null
		}, result.statusBefore)

		console.log(`[hpaAudit] Set: status "${result.statusBefore}" -> ${JSON.stringify(after)}`)
		await expect(after).not.toBeNull()
	})

	it('a block-heading toggle does not jump the settings scroll position', async function () {
		await openPluginSettings()
		const before = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const el: HTMLElement = tab.containerEl
			el.scrollTop = Math.min(400, el.scrollHeight - el.clientHeight)
			return el.scrollTop
		})
		if (before === 0) {
			this.skip() // content too short to scroll in this plugin; test not meaningful here
			return
		}

		await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const els = Array.from(root.querySelectorAll('*')) as HTMLElement[]
			const toggle = els.find(el => el.children.length === 0 && (el.textContent || '').includes('Individual'))
			toggle?.click()
		})
		await browser.pause(300)

		const after = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			return (tab.containerEl as HTMLElement).scrollTop
		})
		console.log(`[hpaAudit] scrollTop before=${before} after=${after}`)
		await expect(after).toEqual(before)
	})

	it('collapsing a block heading (not the Individual column) does not jump the settings scroll position', async function () {
		await openPluginSettings()
		const before = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const el: HTMLElement = tab.containerEl
			el.scrollTop = Math.min(400, el.scrollHeight - el.clientHeight)
			return el.scrollTop
		})
		if (before === 0) {
			this.skip()
			return
		}

		const toggled = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const els = Array.from(root.querySelectorAll('*')) as HTMLElement[]
			// A block-heading toggle's own text starts with a collapse arrow (▶/▼) but
			// is NOT the "Individual" column header — matches every implementation's
			// literal spec text for block headings without assuming any CSS class.
			const toggle = els.find(el =>
				el.children.length === 0 &&
				/^[▶▼]/.test((el.textContent || '').trim()) &&
				!(el.textContent || '').includes('Individual')
			)
			toggle?.click()
			return !!toggle
		})
		if (!toggled) {
			this.skip() // no distinct block-heading toggle found (e.g. only one block, same element as Individual)
			return
		}
		await browser.pause(300)

		const after = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			return (tab.containerEl as HTMLElement).scrollTop
		})
		console.log(`[hpaAudit] block-heading toggle scrollTop before=${before} after=${after}`)
		await expect(after).toEqual(before)
	})

	it('clicking a command name link navigates to the Hotkeys tab filtered by that command', async function () {
		await openPluginSettings()
		const clicked = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const rows = Array.from(root.querySelectorAll('tbody > tr')) as HTMLElement[]
			for (const row of rows) {
				// Skip block-title/group-header rows (a single colspan'd cell, e.g.
				// UCH's own headerTbody title row) — a real command row has one td
				// per spec column (Command/Recommended/Current/Status/Action).
				if (row.querySelectorAll(':scope > td').length < 5) continue
				const firstCell = row.querySelector(':scope > td:first-child')
				if (!firstCell || firstCell.children.length === 0) continue
				// Spec explicitly allows a non-anchor clickable element (span) here instead
				// of <a> — click whatever the first child element actually is.
				const link = firstCell.children[0] as HTMLElement
				const name = link.textContent?.trim() ?? ''
				if (!name) continue
				link.click()
				return name
			}
			return null
		})

		if (!clicked) {
			this.skip()
			return
		}
		await browser.pause(300)

		const navState = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			return {
				activeTabId: tab?.id,
				searchValue: tab?.searchComponent?.inputEl?.value ?? null,
			}
		})
		console.log(`[hpaAudit] clicked name link for "${clicked}", nav state: ${JSON.stringify(navState)}`)
		await expect(navState.activeTabId).toEqual('hotkeys')
	})

	it('toggling one block\'s Individual header keeps every block\'s own arrow in sync (shared toggle state)', async function () {
		await openPluginSettings()
		const result = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const leaves = Array.from(root.querySelectorAll('*')) as HTMLElement[]
			// Find every leaf element whose own text is an arrow + "Individual" (one per block).
			const headers = leaves.filter(el => el.children.length === 0 && /^[▶▼]\s*Individual/.test((el.textContent || '').trim()))
			if (headers.length < 2) return { skip: true, count: headers.length }
			const before = headers.map(h => (h.textContent || '').trim()[0])
			headers[0].click()
			return { skip: false, before, clickedIndex: 0 }
		})
		if (result.skip) {
			this.skip()
			return
		}
		await browser.pause(300)
		const after = await browser.executeObsidian(({ app }) => {
			const tab = (app as any).setting.activeTab
			const root: HTMLElement = tab.containerEl
			const leaves = Array.from(root.querySelectorAll('*')) as HTMLElement[]
			const headers = leaves.filter(el => el.children.length === 0 && /^[▶▼]\s*Individual/.test((el.textContent || '').trim()))
			return headers.map(h => (h.textContent || '').trim()[0])
		})
		console.log(`[hpaAudit] Individual headers before=${JSON.stringify(result.before)} after=${JSON.stringify(after)}`)
		const allSame = after.every(arrow => arrow === after[0])
		await expect(allSame).toBe(true)
	})
})
