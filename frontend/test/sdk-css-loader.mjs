// Node tests execute the UI SDK without Vite. Map its CSS modules to stable
// class names only in the test process; production and browser tests use Vite.
import { registerHooks } from 'node:module';

registerHooks({
  load(url, context, nextLoad) {
    if (url.includes('/node_modules/@openai/apps-sdk-ui/') && url.endsWith('.css')) {
      return {
        format: 'module',
        shortCircuit: true,
        source:
          'export default new Proxy(Object.create(null), { get: (_, name) => typeof name === "string" ? name : undefined });',
      };
    }
    return nextLoad(url, context);
  },
});
