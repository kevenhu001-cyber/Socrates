import { contentText, requestMessages } from './requestBody.js';

/** Classify an explicit downloadable image format from the current user turn.
 * Never infer file delivery from a file name, model output or a tool result. */
export function visualFileExports(body: unknown): ReadonlySet<string> {
  const latest = requestMessages(body).filter((message) => message.role === 'user').at(-1);
  const text =
    typeof latest?.rawText === 'string'
      ? latest.rawText
      : (contentText(latest?.content).split('[Attached file:', 1)[0] ?? '');
  const intent = text
    .slice(0, 16000)
    .replace(
      /“([^”\n]*)”|「([^」\n]*)」|"([^"\n]*)"|\x60([^\x60\n]*)\x60/g,
      (_match: string, ...captures: unknown[]) => {
        const quoted = captures.slice(0, 4).find((value) => typeof value === 'string') || '';
        return /^(?:[\w .-]*\.)?(?:png|jpe?g|webp|gif|svg)$/i.test(quoted) ? quoted : ' ';
      },
    );
  const formats = new Set<string>();
  for (const clause of intent.split(/[，,。！？；;!?\n]|\.(?=\s|$)/)) {
    const request = clause.trim();
    if (
      /^(?:如何|怎么|怎样|\b(?:how|what|why)\b)|(?:给|写|提供|展示).{0,8}(?:代码|源码)|\b(?:source code|(?:code|script) (?:that|to|for))\b/i.test(
        request,
      ) ||
      /^(?:no|without)\s+|(?:无需|不必|不要|不用|不需要|别)\s*(?:再)?(?:导出|下载|保存|另存)|\b(?:don['’]t|do not|no need to|without)\s+(?:export|download|save|attach|provide)\b/i.test(
        request,
      )
    ) {
      continue;
    }
    const delivery = request.match(
      /(?:导出|下载|另存为|保存为|保存成|\b(?:export|download|save)\b|\bdownloadable\b)/i,
    );
    const namedFile =
      /(?:给我|提供|附上|输出|生成)\s*(?:一[个份]\s*)?\.?(?:png|jpe?g|webp|gif|svg)\s*文件|\b(?:attach|provide|deliver|give me)\s+(?:a\s+|the\s+)?(?:png|jpe?g|webp|gif|svg)\s+file\b/i.exec(
        request,
      );
    const conversion =
      /\bconvert\b.{0,60}?\bto\s+\.?(png|jpe?g|webp|gif|svg)\b|(?:转换成|转为|转成)\s*\.?(png|jpe?g|webp|gif|svg)\b/i.exec(
        request,
      );
    if (!delivery && !namedFile && !conversion) continue;
    const before = delivery ? request.slice(0, delivery.index) : '';
    const after = delivery ? request.slice((delivery.index ?? 0) + delivery[0].length) : '';
    // "PNG download" is valid, but don't treat an earlier SVG subject as an
    // additional requested export in "draw the SVG diagram and export PNG".
    const namedDownload = /^(?:a\s+|the\s+)?(png|jpe?g|webp|gif|svg)\s*$/i.exec(before.trim());
    const phrase =
      conversion?.[1] ||
      conversion?.[2] ||
      namedFile?.[0] ||
      after + ' ' + (namedDownload?.[1] ?? '');
    for (const [format] of phrase.matchAll(/\b(?:png|jpe?g|webp|gif|svg)\b/gi)) {
      const normalized = format.toLowerCase();
      formats.add(normalized === 'jpeg' ? 'jpg' : normalized);
    }
  }
  return formats;
}
