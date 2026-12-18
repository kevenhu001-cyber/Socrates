/* Live simulation control state uses the same nonce boundary as the repair
   bridge. Sandboxed model-controlled frames cannot read the nonce, while the
   trusted parent renderer may publish a small, bounded widget summary. */

type AndroidWidgetBridge = {
  widget?: (nonce: string, id: string, title: string, details: string, epoch: string) => void;
};

function bridge(): AndroidWidgetBridge | undefined {
  return (window as unknown as { SocratesAndroidRender?: AndroidWidgetBridge }).SocratesAndroidRender;
}

function credentials(): { nonce: string; epoch: string } {
  const output = document.querySelector<HTMLElement>('[data-socrates-output]');
  return {
    nonce: output?.dataset.repairNonce || '',
    epoch: output?.dataset.renderEpoch || '',
  };
}

export function publishAndroidWidgetContext(id: string, title: string, details: string): void {
  const { nonce, epoch } = credentials();
  if (nonce && epoch) bridge()?.widget?.(nonce, id, title, details, epoch);
}

export function unpublishAndroidWidgetContext(id: string): void {
  const { nonce, epoch } = credentials();
  if (nonce && epoch) bridge()?.widget?.(nonce, id, '', '', epoch);
}
