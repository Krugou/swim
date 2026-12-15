import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useReservationData } from '@/lib/hooks/use-reservation-data';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useReservationData', () => {
  it('fetches a resource and analyzes its upcoming reservations', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z')); // 12:00 in Helsinki
    const event = (start: string, end: string, title: string, type = 'Harjoitusvaraus') => ({
      reservation_type_name: type,
      title,
      resource_id: '1443',
      resource_name_html: '<span class="resource_name">Matinkylän uimahalli, terapia-allas</span>',
      start,
      end,
    });
    const events = [
      event('2026-12-15 12:30:00', '2026-12-15 13:30:00', 'CETUS ESPOO RY'),
      event('2026-12-15 13:30:00', '2026-12-15 15:00:00', 'Fake Event', 'Fake Event'),
    ];
    // One request per Helsinki day: today's bookings, then an empty tomorrow
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ result: events, errors: [] }) })
      .mockResolvedValue({ ok: true, json: async () => ({ result: [], errors: [] }) });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useReservationData('1443'), { wrapper });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    // A day ahead, so a closed hall can show its next free time after opening
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.data?.hasReservationInNext1Hour).toBe(true);
    expect(result.current.data?.upcomingReservations).toEqual([
      { organization: 'CETUS ESPOO RY', resourceName: 'terapia-allas', timeRange: '12:30 - 13:30' },
    ]);
    queryClient.clear();
  });
});
