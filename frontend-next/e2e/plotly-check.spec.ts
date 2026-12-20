import { expect, test } from '@playwright/test';

/* paper_chart regression coverage: the engine loads the basic plotly dist
   (line/bar/scatter only), so this spec fails if a dependency swap or a
   contract change breaks the real pipeline — saved tool record ->
   Visualization -> PlotlyChart. */
test('paper_chart renders with the basic plotly dist', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const richId = 'dafaaace-4212-4e79-9355-c910c6cf6ee8';
  await page.addInitScript(() => {
    try {
      localStorage.setItem('socrates-cookie-consent', 'essential');
    } catch {
      /* ignore */
    }
  });
  await page.route('**/api/v2/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v2/auth/me')
      return route.fulfill({
        json: { user: { id: 'u', email: 's@test', displayName: 'S', preferences: {} } },
      });
    if (url.pathname === '/api/v2/auth/csrf-token') return route.fulfill({ json: { ok: true } });
    if (url.pathname === '/api/v2/config') return route.fulfill({ json: { hasBeagleKey: true } });
    if (url.pathname === '/api/v2/api-keys') return route.fulfill({ json: { providers: [] } });
    if (url.pathname === '/api/v2/research-jobs') {
      return route.fulfill({ json: { jobs: [] } });
    }
    if (url.pathname === '/api/v2/projects') return route.fulfill({ json: { projects: [] } });
    if (url.pathname === '/api/v2/sessions')
      return route.fulfill({ json: { sessions: [], nextCursor: null } });
    if (url.pathname === `/api/v2/sessions/${richId}`)
      return route.fulfill({
        json: {
          id: richId,
          title: 'Paper',
          messages: [
            { id: 'u1', role: 'user', rawText: 'chart' },
            {
              id: 'a1',
              role: 'assistant',
              rawText: 'Here.',
              toolCalls: [
                {
                  id: 'paper',
                  name: 'render_visualization',
                  input: {
                    template: 'paper_chart',
                    title: 'Paper chart',
                    payload: {
                      categories: ['A', 'B', 'C'],
                      series: [
                        { name: 'Line', kind: 'line', data: [3, 5, 4] },
                        { name: 'Bars', kind: 'bar', data: [2, 4, 3] },
                        { name: 'Dots', kind: 'scatter', data: [1, 3, 2] },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      });
    return route.fulfill({ json: {} });
  });
  await page.goto(`/chat/${richId}`);
  const figure = page.getByRole('region', { name: 'Paper chart' });
  await expect(figure).toBeVisible({ timeout: 15000 });
  await expect(figure.locator('svg').first()).toBeVisible({ timeout: 15000 });
  expect(errors).toEqual([]);
});
