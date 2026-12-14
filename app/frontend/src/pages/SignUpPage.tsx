import { Link } from 'react-router-dom';
import { SignUpForm } from '../features/auth/ui/SignUpForm';

export const SignUpPage = () => {
	return (
		<div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
			<div className="w-full max-w-md bg-white p-8 rounded-xl shadow-lg">
				<div className="text-center mb-8">
					<h1 className="text-3xl font-bold text-gray-900">Create Account</h1>
					<p className="text-gray-600 mt-2">Sign up for a new account</p>
				</div>

				<SignUpForm />

				<p className="text-center text-sm text-gray-400 mt-6">
					Already have an account?{' '}
					<Link to="/login" className="text-blue-600 hover:underline">
						Login
					</Link>
				</p>
			</div>
		</div>
	);
};
