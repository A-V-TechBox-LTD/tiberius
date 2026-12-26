// The documentation site. DOCS_SITE and DOCS_BASE: where it is published (the address, and the folder below it).
// Links between pages are relative, so it works in any folder.
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

const group = (label, folder, items, collapsed = false) => ({ label, collapsed, items: items.map(i => `${folder}/${i}`) });

export default defineConfig({
	site: process.env.DOCS_SITE,
	base: process.env.DOCS_BASE,
	trailingSlash: 'always',
	integrations: [starlight({
		title: 'Tiberius',
		logo: { src: './src/assets/logo.svg' },
		customCss: ['./src/styles/tiberius.css'],
		sidebar: [
			{ label: 'Start', items: [{ slug: 'index', label: 'What is Tiberius' }, 'features', 'gallery'] },
			{ label: 'Set up', items: ['setup/install', 'guides/https', 'setup/email', 'setup/microsoft-365'] },
			{ label: 'Integrations', items: [
				{ slug: 'integrations', label: 'Overview' },
				group('Devices', 'integrations', ['broadlink', 'esphome', 'matter', 'mqtt', 'roborock', 'shelly', 'tuya']),
				group('Cameras and network', 'integrations', ['camera', 'frigate', 'reolink', 'unifi']),
				group('Music and weather', 'integrations', ['homepod', 'spotify', 'weather']),
				group('AI', 'integrations', ['anthropic', 'openai', 'elevenlabs']),
			] },
			{ label: 'Variables', items: [{ slug: 'variables' }, ...['general', 'email-and-sign-in', 'devices', 'cameras-and-network', 'music-and-weather', 'ai'].map(p => `variables/${p}`)] },
			group('Guides', 'guides', ['floorplans', 'wall-screens', 'iphone', 'notifications', 'arrive-and-leave', 'update']),
			'reference/troubleshooting',
		],
	})],
});
