import { RetryableError } from "./generate";

/** The message to show for a failed request. */
export function errorText(err: unknown): string {
	if (err instanceof RetryableError) return `${err.message.split("\n")[0]} Try again in a moment.`;
	if (err instanceof TypeError) return "Couldn't reach Cutroom's server. Check the connection and try again.";
	return err instanceof Error ? err.message : String(err);
}
