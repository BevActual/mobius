import { describe, expect, it } from 'vitest';
import { signInProblem } from './useDeskNeeds';

describe('an account that needs connecting again', () => {
  it('is one that no longer lets Mobius in, not one that could not be reached', () => {
    expect(signInProblem('The mail server did not accept that address and password. Most accounts need an app password.')).toBe(true);
    expect(signInProblem('The mail server refused to sign in: too many')).toBe(true);
    expect(signInProblem('The Google sign-in has ended. Choose Sign in again.')).toBe(true);
    expect(signInProblem('The password for this account is missing. Remove it and connect it again.')).toBe(true);
    expect(signInProblem('Could not reach imap.password.example: timed out')).toBe(false);
    expect(signInProblem('The server answered 503.')).toBe(false);
  });
});
