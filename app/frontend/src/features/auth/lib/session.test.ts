import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { closeSocketSession } = vi.hoisted(() => ({ closeSocketSession: vi.fn() }));
vi.mock("../../../lib/socket", () => ({ closeSocketSession }));

import { endSession, isSessionRejected, startSession } from "./session";

describe("session lifecycle", () => {
	const storage = new Map<string, string>();

	beforeEach(() => {
		storage.clear();
		closeSocketSession.mockClear();
		vi.stubGlobal("localStorage", {
			setItem: (key: string, value: string) => storage.set(key, value),
			removeItem: (key: string) => storage.delete(key),
		});
	});

	it("closes the socket and removes the token on logout", () => {
		storage.set("jwtToken", "token-a");
		endSession();
		expect(storage.has("jwtToken")).toBe(false);
		expect(closeSocketSession).toHaveBeenCalledOnce();
	});

	it("closes a previous account's socket when another account logs in", () => {
		storage.set("jwtToken", "token-a");
		startSession("token-b");
		expect(storage.get("jwtToken")).toBe("token-b");
		expect(closeSocketSession).toHaveBeenCalledOnce();
	});
});

const httpError = (status: number) =>
	new AxiosError("request failed", undefined, undefined, undefined, {
		status,
		statusText: "",
		headers: {},
		config: { headers: new AxiosHeaders() },
		data: {},
	});

describe("isSessionRejected", () => {
	it.each([401, 404])("ends the session when /auth/me answers %i", (status) => {
		expect(isSessionRejected(httpError(status))).toBe(true);
	});

	it("keeps the session on a server error", () => {
		expect(isSessionRejected(httpError(500))).toBe(false);
	});

	it("keeps the session on a network failure with no response", () => {
		expect(isSessionRejected(new AxiosError("Network Error"))).toBe(false);
	});
});
