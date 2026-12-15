/**
 * KaTeX is by far the heaviest dependency in the chat bundle (roughly 500K
 * uncompressed). It lives behind a dynamic import so Markdown can typeset
 * prose as soon as its own chunk lands; this module is fetched only when a
 * message actually contains math delimiters, and at most once per session.
 */
import rehypeKatex from 'rehype-katex';
import type { ComponentPropsWithoutRef } from 'react';
import type ReactMarkdown from 'react-markdown';
import 'katex/dist/katex.min.css';
import { mathOptions } from './mathText';

export type RehypePlugins = NonNullable<
  ComponentPropsWithoutRef<typeof ReactMarkdown>['rehypePlugins']
>;

export const katexRehypePlugins: RehypePlugins = [
  [rehypeKatex, { strict: 'ignore', ...mathOptions() }],
];
