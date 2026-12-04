// Keep real HTTP integration coverage without writing test destinations into
// the production allow-list. Only this test process maps one official URL to
// its own loopback fixture; all application requests are otherwise unchanged.
export function redirectProviderFixture(url, localUrl) {
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (input, options) =>
    input === url ? fetchBefore(localUrl, options) : fetchBefore(input, options);
  return () => {
    globalThis.fetch = fetchBefore;
  };
}
