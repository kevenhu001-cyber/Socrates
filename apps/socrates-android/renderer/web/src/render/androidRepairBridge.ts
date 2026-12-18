/* Capability for the narrow native composer bridge. Android injects
   JavascriptInterface objects into every frame, so model-controlled sandbox
   script could otherwise write directly to the composer. The nonce is present
   only on the parent renderer document, which opaque sandboxed frames cannot
   read; they can only guess the 128-bit value. */

type AndroidRepairBridge = {
  repair?: (nonce: string, prompt: string) => void;
};

function bridge(): AndroidRepairBridge | undefined {
  return (window as unknown as { SocratesAndroidRender?: AndroidRepairBridge }).SocratesAndroidRender;
}

function repairNonce(): string {
  return document.querySelector<HTMLElement>('[data-socrates-output]')?.dataset.repairNonce || '';
}

export function repairThroughAndroidBridge(prompt: string): void {
  const nonce = repairNonce();
  if (nonce) bridge()?.repair?.(nonce, prompt);
}
