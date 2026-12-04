/** Clipboard write with the shadcn textarea fallback (denied permission,
 * insecure context). Restores focus to whatever held it before. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    try {
      const { copyTextWithShadcnTextarea } = await import('../legacy-controls/clipboardTextarea');
      await copyTextWithShadcnTextarea(text);
      return true;
    } catch (_) {
      // Clipboard denial is recoverable; the caller shows 「复制失败」.
      return false;
    }
  }
}
