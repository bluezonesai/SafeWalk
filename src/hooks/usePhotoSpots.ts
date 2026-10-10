import { useCallback, useEffect, useState } from 'react';
import { fetchPhotoSpots, type PhotoSpot } from '../data/photoSpots';
import type { AnalyzedRoute } from '../types';

export type PhotoSpotsState = { status: 'idle' | 'loading' | 'done' | 'unavailable'; spots: PhotoSpot[]; retry: () => void };

/** Loads photo spots for the selected route; "unavailable" means the lookup failed, not that there are none. */
export function usePhotoSpots(route: AnalyzedRoute | null): PhotoSpotsState {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const [state, setState] = useState<PhotoSpotsState>({ status: 'idle', spots: [], retry });
  const key = route ? `${route.raw.id}|${route.raw.encodedShape}` : null;
  useEffect(() => {
    if (!route || !key) {
      setState({ status: 'idle', spots: [], retry });
      return;
    }
    const controller = new AbortController();
    setState({ status: 'loading', spots: [], retry });
    void fetchPhotoSpots(key, route.raw.geometry, controller.signal).then((spots) => {
      if (controller.signal.aborted) return;
      setState(spots ? { status: 'done', spots, retry } : { status: 'unavailable', spots: [], retry });
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return state;
}
