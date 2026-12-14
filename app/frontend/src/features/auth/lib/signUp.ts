// Mirrors the backend RegisterDto so the form explains a rejection before the request is sent.
export const MIN_PASSWORD_LENGTH = 8;

// Counts characters the way class-validator's MinLength (validator.js isLength) does:
// a surrogate pair (e.g. an emoji) or a character plus its variation selector counts once.
export function passwordLength(password: string): number {
	const presentationSequences = password.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/g) ?? [];
	const surrogatePairs = password.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g) ?? [];
	return password.length - presentationSequences.length - surrogatePairs.length;
}

export interface SignUpFields {
	username: string;
	password: string;
	confirmPassword: string;
}

export function getSignUpError({ username, password, confirmPassword }: SignUpFields): string | null {
	if (!username.trim()) return 'Username is required';
	if (passwordLength(password) < MIN_PASSWORD_LENGTH) {
		return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
	}
	if (password !== confirmPassword) return 'Passwords do not match';
	return null;
}
