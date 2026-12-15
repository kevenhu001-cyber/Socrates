import { googleFonts } from '@docx-editor.dev/fonts/google';

/* Shared Google-catalog resolver for both office editors. `packagedFonts()`
   covers the Latin document defaults (Calibri/Times/Arial…) locally with no
   network; this resolver answers everything else — crucially the CJK faces
   (Noto Sans SC/TC/JP/KR) that Chinese documents need, substituted for
   SimSun/Microsoft YaHei and friends so the "fonts unavailable" banner does
   not appear on every Chinese document.

   Faces are fetched on demand from the commit-pinned, hash-verified jsDelivr
   catalog and install in the background, so first paint never waits on the
   4.6–8.5 MB CJK downloads. A fetch failure degrades gracefully to the
   previous behaviour (substitute notice + system fallback), never an error.

   Network path: catalog fetches are rewritten to the server's font proxy
   (`/api/fonts/proxy`), which disk-caches each face so jsDelivr reachability
   only matters once per server, not per browser. The client still verifies
   every download by sha256 against the pinned catalog, so proxying adds no
   trust requirement. If the proxy itself fails, the resolver records a
   per-face failure and the editor degrades to the substitute notice — never
   an error. */
const proxiedFetcher: typeof fetch = (input, init) => {
  const url =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (url.startsWith('https://cdn.jsdelivr.net/gh/google/fonts@')) {
    return fetch('/api/v2/fonts/proxy?url=' + encodeURIComponent(url), init);
  }
  return fetch(input, init);
};

let shared: ReturnType<typeof googleFonts> | null = null;

export function officeGoogleFonts() {
  if (!shared) {
    shared = googleFonts({
      cjk: true,
      fetcher: proxiedFetcher,
      substitute: {
        /* Office's default heading face. Calibri Light is Calibri in a light
           weight, so metric-compatible Carlito keeps pagination correct. */
        'Calibri Light': 'Carlito',
      },
    });
  }
  return shared;
}
