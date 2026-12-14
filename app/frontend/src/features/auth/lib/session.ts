import { isAxiosError } from "axios";

// Only a rejected token (401) or a deleted account (404) ends the stored session.
// A server or network failure keeps the token so the next load can retry.
export function isSessionRejected(error: unknown): boolean {
	const status = isAxiosError(error) ? error.response?.status : undefined;
	return status === 401 || status === 404;
}
