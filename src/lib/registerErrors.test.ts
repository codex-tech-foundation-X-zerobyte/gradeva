import { describe, expect, it } from 'vitest';
import { explainAuthError, isAlreadyRegistered } from './registerErrors';

describe('register errors', () => {
  it('spots an email that is already registered', () => {
    expect(isAlreadyRegistered('User already registered')).toBe(true);
    expect(isAlreadyRegistered('Password too short')).toBe(false);
  });
  it('explains the stuck unconfirmed account and the wrong password', () => {
    expect(explainAuthError('Email not confirmed')).toContain('delete this user');
    expect(explainAuthError('Invalid login credentials')).toContain('different password');
  });
});
