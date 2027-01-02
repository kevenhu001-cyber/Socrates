/**
 * read_attachment executor.
 *
 * Lets the model actively read a file the user attached to the
 * conversation (). The user message carries
 * `[Attached file: "name" (mime, size) — fileId: <uuid>]` pointers; this
 * executor resolves that id against the caller's own uploads (ownership
 * enforced inside attachmentReader) and returns one page of extracted
 * text, a vision description for images, or metadata for media files.
 */

import {
  AttachmentReadError,
  formatAttachmentReadOutput,
  readAttachmentForUser,
} from '../../../../services/embeddings/attachmentReader.js';
import { attachedPdfPage } from '../../prepare/attachments.js';
import { requestMessages } from '../requestBody.js';
import { isUuid } from '../../../../lib/validate.js';
import type { ToolExecutor, ToolExecutionResult } from './types.js';
import type { ToolResult } from '../types.js';

export const executeReadAttachment: ToolExecutor = async (
  args,
  call,
  ctx,
): Promise<ToolExecutionResult> => {
  const { emitter, req } = ctx;
  let result: ToolResult;

  const fail = (
    code: string,
    retryable: boolean,
    detail: string,
    userMessage = '无法读取该附件。',
  ): ToolExecutionResult => {
    result = { status: 'failed', error: code, errorCode: code, retryable };
    emitter.event('tool_result', {
      id: call.id,
      ok: false,
      status: 'failed',
      output: '',
      error: code,
      errorCode: code,
      retryable,
      userMessage,
      detail,
    });
    return { result };
  };

  const fileId = String(args.fileId || args.file_id || '').trim();
  if (!isUuid(fileId)) {
    return fail(
      'invalid_file_id',
      false,
      'Pass the fileId uuid exactly as shown in the [Attached file: …] pointer.',
    );
  }
  if (!req.userId) {
    return fail('unauthenticated', false, 'No authenticated user on this request.');
  }

  try {
    emitter.event('tool_progress', {
      id: call.id,
      phase: 'reading',
      chunk: '正在读取与分析附件内容…',
    });
    const page = await readAttachmentForUser({
      fileId,
      userId: req.userId,
      offset: Number(args.offset) || 0,
      limit: Number(args.limit) || 0,
      question: typeof args.question === 'string' ? args.question : undefined,
      targetPdfPage: await attachedPdfPage(requestMessages(req.body), fileId, req.userId),
    });
    const output = formatAttachmentReadOutput(page);
    // A missing PDF body is not a successful read. Keep the parser-owned
    // explanation in the model's failure feedback, not a fabricated excerpt.
    // Partial text, a search with no hits, and metadata-only media retain
    // their existing semantics.
    const unavailable = page.pdfReadFailure;
    const status = unavailable ? 'failed' : 'completed';
    const source = !unavailable && page.pdfPage !== undefined && page.verifiedPdfRevision
      ? ctx.publicRuntime?.registerReadPdfSource(
          req.userId, page.fileId, page.verifiedPdfRevision, page.name, page.pdfPage,
        )
      : undefined;
    const failure = unavailable
      ? { error: unavailable, errorCode: unavailable }
      : {};
    result = {
      status,
      ...failure,
      output: source ? `[Verified PDF page ${source.page}: ${source.id}]\n${output}` : output,
      ...(unavailable && { detail: page.note }),
      retryable: false,
    };
    emitter.event('tool_result', {
      id: call.id,
      ok: !unavailable,
      status,
      ...failure,
      output: unavailable ? '' : output,
      fileId: page.fileId,
      fileName: page.name,
      mimeType: page.mimeType,
      offset: page.offset,
      returnedChars: page.returnedChars,
      totalChars: page.totalChars,
      hasMore: page.hasMore,
      ...(page.search ? { searchQuery: page.search.query, searchHits: page.search.hitCount } : {}),
      retryable: false,
      userMessage: unavailable === 'pdf_page_out_of_range'
        ? '该 PDF 中不存在所请求的页面'
        : unavailable === 'pdf_page_not_parsed'
          ? '所请求的 PDF 页面超出本次读取范围'
          : unavailable
            ? '未能提取所请求的 PDF 文本'
            : '已读取附件 ' + page.name,
    });
  } catch (err) {
    if (err instanceof AttachmentReadError) {
      const userMessage =
        err.code === 'file_not_found'
          ? '附件不存在或已被删除。'
          : err.code === 'encrypted'
            ? '该附件已加密或设有密码，无法读取。'
            : err.code === 'unsupported_type'
              ? '暂不支持读取该文件格式。'
              : '无法读取该附件。';
      return fail(err.code, err.retryable, err.message, userMessage);
    }
    const message = (err as Error)?.message || String(err);
    return fail('read_failed', true, message);
  }
  return { result };
};
