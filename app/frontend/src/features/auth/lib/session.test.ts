import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";
import { isSessionRejected } from "./session";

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
