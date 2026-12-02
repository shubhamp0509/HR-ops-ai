import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithAuth, userWithRole } from '@/test/render';
import { App } from './App';

describe('App routing', () => {
  it('sends a signed-out user to the login page', () => {
    renderWithAuth(<App />, null, '/inbox');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('lands each role on its home area', () => {
    renderWithAuth(<App />, userWithRole('hr_agent'), '/');
    expect(screen.getByRole('heading', { name: 'HR inbox' })).toBeInTheDocument();
  });

  it('blocks an employee from the HR inbox with a clear message', () => {
    renderWithAuth(<App />, userWithRole('employee'), '/inbox');
    expect(screen.getByText(/don't have access to HR inbox/)).toBeInTheDocument();
  });

  it('tells employees they are talking to an AI', () => {
    renderWithAuth(<App />, userWithRole('employee'), '/chat');
    expect(screen.getByText(/chatting with an AI assistant/)).toBeInTheDocument();
  });
});
