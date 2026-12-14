export const PANEL_CONFIG = {
	panels: {
		// Cutroom layout: tools + preview share the left column (percent of it); properties = the full-height right panel
		// (the Ask sidebar: question box and history; a generated tool docks under the preview)
		tools: 30,
		preview: 70,
		properties: 24,
		mainContent: 60,
		timeline: 40,
	},
} as const;
