/* DOCX preview engine — mammoth converts the document to semantic HTML,
   then DOMPurify sanitizes it before it reaches the DOM (mammoth output is
   document content, not app markup, so it never renders raw). */

import DOMPurify from 'dompurify';
import mammoth from 'mammoth';
import type { PreviewEngine, PreviewEngineCallbacks } from './types';

export async function loadDocxEngine(
  data: ArrayBuffer,
  container: HTMLElement,
  callbacks: PreviewEngineCallbacks,
): Promise<PreviewEngine> {
  const { value } = await mammoth.convertToHtml({ arrayBuffer: data });
  const host = document.createElement('div');
  host.className = 'doc-preview-docx';
  const body = document.createElement('div');
  body.className = 'docx-body';
  body.innerHTML = DOMPurify.sanitize(value, {
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onclick', 'onload'],
  });
  host.appendChild(body);
  container.replaceChildren(host);
  callbacks.onReady();
  return {
    destroy() {
      container.replaceChildren();
    },
  };
}
