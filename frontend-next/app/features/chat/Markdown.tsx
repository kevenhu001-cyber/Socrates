import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import 'katex/dist/katex.min.css';
import styles from './chat.module.css';

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

export default function Markdown() {
  return <MarkdownTextPrimitive className={styles.markdown} remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} />;
}
