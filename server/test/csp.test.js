// @ts-check
/**
 * csp — regression tests for the generated SPA Content-Security-Policy.
 *
 * The policy deliberately uses 'unsafe-inline' while interactive visualization
 * documents are embedded as srcdoc (a srcdoc inherits the parent CSP). It must
 * never combine that keyword with script hashes: CSP3 makes the browser ignore
 * 'unsafe-inline' when a hash is present, which silently reverts the policy to
 * hash-only enforcement and breaks those visualizations.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const NGINX_CONF = readFileSync(`${REPO}ops/nginx/csp-spa.conf`, 'utf8');

/* Hosts that were allow-listed after their last consumer was removed.
 * Re-adding any of them requires naming the consumer in the generator. */
const RETIRED_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

function scriptSrc() {
  return /script-src ([^;"]+)/.exec(NGINX_CONF)?.[1] ?? '';
}

describe('csp: nginx SPA policy', () => {
  test('emits a Content-Security-Policy header', () => {
    assert.match(NGINX_CONF, /add_header Content-Security-Policy "/);
    assert.match(NGINX_CONF, /" always;/);
  });

  test('uses exactly one inline-script mechanism', () => {
    const value = scriptSrc();
    assert.ok(value.includes("'unsafe-inline'"), 'srcdoc visualizations require unsafe-inline');
    assert.ok(!/'sha256-/.test(value), 'hashes must not coexist with unsafe-inline');
  });

  test('keeps the hardening directives that a <meta> CSP cannot express', () => {
    for (const directive of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) {
      assert.ok(NGINX_CONF.includes(directive), `nginx policy lost: ${directive}`);
    }
  });

  test("never ships 'unsafe-eval'", () => {
    assert.ok(scriptSrc().length > 0, 'no script-src directive found');
    assert.ok(
      !scriptSrc().includes("'unsafe-eval'"),
      "script-src must not ship 'unsafe-eval'; it is an ALLOW_DEV_EVAL=1 runtime opt-in only",
    );
  });

  test('permits the pdf.js WebAssembly decoders', () => {
    assert.ok(scriptSrc().includes("'wasm-unsafe-eval'"));
  });
});

describe('csp: retired third-party hosts stay out', () => {
  for (const host of RETIRED_HOSTS) {
    test(`${host} is absent from the nginx policy`, () => {
      assert.ok(!NGINX_CONF.includes(host), `${host} returned to the SPA CSP`);
    });
  }
});
