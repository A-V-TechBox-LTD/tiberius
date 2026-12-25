// Code blocks: long ones can be folded (Files.astro)
import { defineEcConfig } from '@astrojs/starlight/expressive-code';
import { pluginCollapsibleSections } from '@expressive-code/plugin-collapsible-sections';

export default defineEcConfig({
	plugins: [pluginCollapsibleSections()],
	defaultProps: { wrap: true, frame: 'none' },
});
