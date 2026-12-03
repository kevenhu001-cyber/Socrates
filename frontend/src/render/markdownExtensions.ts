import { Renderer, type MarkedExtension } from 'marked';

interface MarkedRendererInstance {
  use?: (extension: MarkedExtension) => unknown;
  __socratesTableExtension?: boolean;
}

/** Keep Marked's cell rendering and alignment inside Socrates' scrollable table. */
export function installMarkedExtensions(markedInstance: unknown): void {
  const target = markedInstance as MarkedRendererInstance | null | undefined;
  if (!target || target.__socratesTableExtension || typeof target.use !== 'function') return;

  target.use({
    renderer: {
      table(token): string {
        // Marked 18 passes a table token, not pre-rendered header and body strings.
        const table = Renderer.prototype.table.call(this, token);
        return (
          '<div class="ds-table-wrap" role="region" tabindex="0" aria-label="Data table">\n' +
          table.replace(/^<table>/, '<table class="ds-table">') +
          '</div>\n'
        );
      },
    },
  });
  target.__socratesTableExtension = true;
}
