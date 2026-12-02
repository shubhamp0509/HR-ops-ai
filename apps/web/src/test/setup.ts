import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// findBy*/waitFor resolve as soon as the condition holds; the default 1 s limit made the sign-out test
// flaky when the machine was busy (Ollama on the CPU, parallel test runs). 5 s only matters under load.
configure({ asyncUtilTimeout: 5_000 });

// jsdom doesn't implement scrolling. Mimic current Chrome, where scrollIntoView returns a Promise,
// so an effect that implicitly returns its result fails here as it does in the browser (white page).
Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as Element['scrollIntoView'];

// Default network: empty lists. Tests that care stub fetch themselves.
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
