export function getAuthErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return null;
}

export function getAuthErrorMessage(error: unknown): string {
  const errorCode = getAuthErrorCode(error);
  if (errorCode) return getMessageForCode(errorCode);
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred. Please try again.';
}

// Convert Firebase error codes to user-friendly messages
function getMessageForCode(errorCode: string): string {
  switch (errorCode) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
      return 'No account found with this email address.';
    case 'auth/wrong-password':
      return 'Incorrect password. Please try again.';
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please check your credentials.';
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please try again later.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in was cancelled.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for authentication.';
    case 'auth/invalid-api-key':
      return 'Authentication service configuration error.';
    case 'auth/missing-email':
      return 'Please enter your email address.';
    default:
      return 'An unexpected error occurred. Please try again.';
  }
}
