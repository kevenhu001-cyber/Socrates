import { createContext } from 'react';

export const PdfQuoteContext = createContext<
  ((quote: { title: string; page: number; text: string }) => void) | undefined
>(undefined);
