import * as path from "path"
import { parseObsidianVersions } from "wdio-obsidian-service";
import { env } from "process";

// Ad-hoc harness for live-driving HPA (Hotkey Preset Assistant) implementations
// in third-party test plugin vaults, each specified via VAULT_PATH below.
// Not part of the regular `npm run test:e2e` suite — run directly:
//   VAULT_PATH=/abs/path/to/vault PLUGIN_ID=<manifest-id> \
//     node_modules/.bin/wdio run tests/e2e/hpa-audit/wdio.conf.mts
// from the UCH repo root (so node_modules/.obsidian-cache resolve).
const cacheDir = path.resolve(".obsidian-cache");

const desktopVersions = await parseObsidianVersions(
	env.OBSIDIAN_VERSIONS ?? "latest/latest",
	{ cacheDir },
);

if (!env.VAULT_PATH) {
	throw new Error("VAULT_PATH env var is required");
}
if (!env.PLUGIN_ID) {
	throw new Error("PLUGIN_ID env var is required (plugin manifest id)");
}

export const config: WebdriverIO.Config = {
	runner: 'local',
	framework: 'mocha',

	specs: [['./specs/hpaAudit.e2e.ts']],

	maxInstances: 1,

	capabilities: desktopVersions.map<WebdriverIO.Capabilities>(([appVersion, installerVersion]) => ({
		browserName: 'obsidian',
		'wdio:obsidianOptions': {
			appVersion, installerVersion,
			// No extra plugins injected — the target vault already has its own
			// plugin installed+enabled in .obsidian/community-plugins.json.
			plugins: [],
			vault: env.VAULT_PATH,
		},
	})),

	services: ["obsidian"],
	reporters: ['obsidian'],

	mochaOpts: {
		ui: 'bdd',
		timeout: 120 * 1000,
	},
	waitforInterval: 250,
	waitforTimeout: 8 * 1000,
	logLevel: "warn",

	cacheDir: cacheDir,

	injectGlobals: false,
}
