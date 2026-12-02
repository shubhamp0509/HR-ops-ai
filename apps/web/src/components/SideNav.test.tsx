import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithAuth, userWithRole } from '@/test/render';
import { SideNav } from './SideNav';

const navLabels = () => screen.getAllByRole('link').map((a) => a.textContent);

describe('SideNav', () => {
  it('shows an employee only the chat', () => {
    renderWithAuth(<SideNav role="employee" />, userWithRole('employee'));
    expect(navLabels()).toEqual(['Ask HR']);
  });

  it('shows legal the chat and compliance', () => {
    renderWithAuth(<SideNav role="legal" />, userWithRole('legal'));
    expect(navLabels()).toEqual(['Ask HR', 'Compliance']);
  });

  it('shows an HR admin every area', () => {
    renderWithAuth(<SideNav role="hr_admin" />, userWithRole('hr_admin'));
    expect(navLabels()).toEqual(['Ask HR', 'HR inbox', 'Policies', 'Compliance', 'Quality', 'Settings']);
  });
});
