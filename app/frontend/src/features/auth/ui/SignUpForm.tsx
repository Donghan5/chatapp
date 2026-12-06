import React, { useState, FormEvent } from 'react';
import { useAuth } from '../hooks/useAuth';
import { Input } from "../../../components/atoms/Input";
import { Button } from "../../../components/atoms/Button";

export const SignUpForm = () => {
	const {
		register,
		isLoading,
		error
	} = useAuth();
	const [email, setEmail] = useState('');
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();

		if (!email || !password || !username.trim()) return;

		register({
			email,
			username: username.trim(),
			password
		});
	};

	return (
		<form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full max-w-sm mx-auto">
			<Input id="signup-username" label="Username" autoComplete="username" required maxLength={100} value={username} onChange={(e) => setUsername(e.target.value)} />
			<Input id="signup-email" label="Email" type="email" autoComplete="email" required maxLength={100} value={email} onChange={(e) => setEmail(e.target.value)} />
			<Input id="signup-password" label="Password" type="password" autoComplete="new-password" required minLength={8} aria-describedby="signup-password-hint" value={password} onChange={(e) => setPassword(e.target.value)} />
			<p id="signup-password-hint" className="text-sm text-gray-600">Use at least 8 characters.</p>

			{error && (
				<div role="alert" className="p-3 text-sm text-red-600 bg-red-50 rounded-md">{error}</div>
			)}

			<Button type="submit" size="lg" disabled={isLoading} className="w-full mt-2">
				{isLoading ? 'Signing up...' : 'Sign Up'}
			</Button>
		</form>
	)
}