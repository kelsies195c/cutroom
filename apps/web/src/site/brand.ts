// Set at build time; amplify.yml derives it from the Amplify app id when not given.
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const SITE_INFO = {
	title: "Cutroom",
	description:
		"A browser video editor where every request becomes its own editing tool. Built on OpenCut (MIT).",
	url: SITE_URL,
	openGraphImage: "/open-graph/default.jpg",
	twitterImage: "/open-graph/default.jpg",
	favicon: "/favicon.ico",
};

export const DEFAULT_LOGO_URL = "/logos/opencut/svg/logo.svg";
