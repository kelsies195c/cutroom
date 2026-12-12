import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	compiler: {
		removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["error", "warn", "info"] } : false,
	},
	reactStrictMode: true,
	images: {
		remotePatterns: [
			{ protocol: "https", hostname: "api.iconify.design" },
			{ protocol: "https", hostname: "api.simplesvg.com" },
			{ protocol: "https", hostname: "api.unisvg.com" },
		],
	},
};

export default nextConfig;
