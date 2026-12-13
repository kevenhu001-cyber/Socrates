import { useSearchParams } from 'react-router';

// Sidebar shortcuts open the destination's existing create UI, never a write.
export function useCreateIntent() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('create') === '1';
  function clear() {
    if (!requested) return;
    const next = new URLSearchParams(params);
    next.delete('create');
    void setParams(next, { replace: true, preventScrollReset: true });
  }
  return { requested, clear };
}
