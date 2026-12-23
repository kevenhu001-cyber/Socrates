import { useSearchParams } from 'react-router';

// Sidebar shortcuts open the destination's existing create UI, never a write.
export function useCreateIntent() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('create') === '1';
  const kind = params.get('new');
  function clear() {
    if (!requested && !kind) return;
    const next = new URLSearchParams(params);
    next.delete('create');
    next.delete('new');
    void setParams(next, { replace: true, preventScrollReset: true });
  }
  return { requested, kind, clear };
}
