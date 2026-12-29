import { isAxiosError } from "axios";
import { closeSocketSession } from "../../../lib/socket";

const TOKEN_KEY = "jwtToken";

// Also closes any socket still open for a previous account, so the chat page reconnects
// as the new user instead of sending messages as the old one.
export function startSession(accessToken: string): void {
	closeSocketSession();
	localStorage.setItem(TOKEN_KEY, accessToken);
}

export function endSession(): void {
	localStorage.removeItem(TOKEN_KEY);
	closeSocketSession();
}

// Only a rejected token (401) or a deleted account (404) ends the stored session.
// A server or network failure keeps the token so the next load can retry.
export function isSessionRejected(error: unknown): boolean {
	const status = isAxiosError(error) ? error.response?.status : undefined;
	return status === 401 || status === 404;
}
