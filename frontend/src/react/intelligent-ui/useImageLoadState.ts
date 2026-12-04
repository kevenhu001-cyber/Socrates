import { useLayoutEffect, useRef, useState } from 'react';

type Status = 'pending' | 'loaded' | 'failed';

/** Pixel readiness is distinct from a completed search request. Keep the
 * placeholder for the current source; cached images resolve before paint.
 * Callers key the actual img by source so old events cannot target new pixels. */
export function useImageLoadState(src: string | null) {
  const ref = useRef<HTMLImageElement>(null);
  const [result, setResult] = useState<{ src: string | null; status: Status }>({
    src,
    status: 'pending',
  });
  if (result.src !== src) setResult({ src, status: 'pending' });
  const status = result.src === src ? result.status : 'pending';
  useLayoutEffect(() => {
    const image = ref.current;
    if (src && image?.complete) {
      setResult({ src, status: image.naturalWidth > 0 ? 'loaded' : 'failed' });
    }
  }, [src]);
  return {
    status,
    imageProps: {
      ref,
      'data-image-load': status,
      onLoad: () => setResult({ src, status: 'loaded' }),
      onError: () => setResult({ src, status: 'failed' }),
    },
  };
}
