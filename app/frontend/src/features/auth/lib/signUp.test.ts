import { describe, expect, it } from "vitest";
import { getSignUpError, passwordLength } from "./signUp";

const valid = { username: "alice", password: "12345678", confirmPassword: "12345678" };

describe("getSignUpError", () => {
	it("accepts fields the backend RegisterDto accepts", () => {
		expect(getSignUpError(valid)).toBeNull();
	});

	it("rejects a blank or whitespace-only username", () => {
		expect(getSignUpError({ ...valid, username: "   " })).toBe("Username is required");
	});

	it("rejects passwords shorter than the backend minimum of 8", () => {
		expect(getSignUpError({ ...valid, password: "1234567", confirmPassword: "1234567" })).toBe(
			"Password must be at least 8 characters",
		);
	});

	it("rejects a confirmation that does not match", () => {
		expect(getSignUpError({ ...valid, confirmPassword: "87654321" })).toBe("Passwords do not match");
	});
});

describe("passwordLength", () => {
	it("counts an emoji as one character, like the backend MinLength check", () => {
		expect(passwordLength("😀😀😀😀")).toBe(4);
		expect(getSignUpError({ ...valid, password: "😀😀😀😀", confirmPassword: "😀😀😀😀" })).toBe(
			"Password must be at least 8 characters",
		);
	});

	it("counts a character with a variation selector once", () => {
		expect(passwordLength("\u2764\uFE0F")).toBe(1);
	});
});
