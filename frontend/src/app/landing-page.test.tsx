import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LandingPage } from './landing-page';

const healthy = () => Promise.resolve(Response.json({ status: 'ok' }));

describe('LandingPage', () => {
  it('shows a loading state, then the live API status', async () => {
    const fetchMock = vi.fn(healthy);
    vi.stubGlobal('fetch', fetchMock);
    render(<LandingPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Checking API');
    expect(await screen.findByText('API online')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/health/live', expect.anything());
  });

  it('reports an unreachable API and recovers on retry', async () => {
    const fetchMock = vi
      .fn(healthy)
      .mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', fetchMock);
    render(<LandingPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('API online')).toBeInTheDocument();
  });

  it('treats a server error as unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 502 }))),
    );
    render(<LandingPage />);

    expect(await screen.findByText('API unreachable')).toBeInTheDocument();
  });
});
