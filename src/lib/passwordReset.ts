import { supabase } from './supabase';

async function invokePasswordReset(body: Record<string, string>) {
  const { data, error } = await supabase.functions.invoke('password-reset', { body });
  if (error) {
    let message = 'Could not complete the password reset request. Please try again.';
    if (error.context instanceof Response) {
      try {
        const response = await error.context.clone().json();
        if (typeof response?.error === 'string') message = response.error;
      } catch {
        message = 'Could not reach the password reset service. Check your connection and try again.';
      }
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function requestPasswordReset(email: string): Promise<string> {
  const data = await invokePasswordReset({ action: 'send', email: email.trim().toLowerCase() });
  if (data?.sent !== true || typeof data.challenge_id !== 'string') {
    throw new Error('Could not request a password reset code. Please try again.');
  }
  return data.challenge_id;
}

export async function resetPassword(email: string, challengeId: string, code: string, password: string): Promise<void> {
  const data = await invokePasswordReset({
    action: 'reset',
    email: email.trim().toLowerCase(),
    challenge_id: challengeId,
    code: code.trim(),
    password,
  });
  if (data?.reset !== true) throw new Error('Could not reset your password. Please try again.');
}
