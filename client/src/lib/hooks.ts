import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { localToday } from './dates';
import type { Room, Settings } from './types';

export function useRooms(includeInactive = false) {
  return useQuery({
    queryKey: ['rooms', includeInactive],
    queryFn: () => api.get<{ rooms: Room[] }>('/rooms', includeInactive ? { includeInactive: 1 } : undefined).then((r) => r.rooms),
    staleTime: 60_000,
  });
}

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<{ settings: Settings; today: string }>('/settings'),
    staleTime: 5 * 60_000,
  });
}

/** Today's date in the hotel's configured time zone. */
export function useHotelToday() {
  const s = useSettings();
  return s.data?.today ?? localToday();
}
