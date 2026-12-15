import { RichText } from './RichText';

/** Lazy bridge into the markdown/KaTeX pipeline for callers that are not
 *  part of the async Markdown chunk themselves — reasoning text, topbar
 *  titles — so a static import would hoist react-markdown into the eager
 *  chat bundle. */
export default function RichBlock({
  text,
  inline = false,
}: Readonly<{ text: string; inline?: boolean }>) {
  return <RichText text={text} inline={inline} />;
}
