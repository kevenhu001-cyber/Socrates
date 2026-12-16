import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { motion } from '../lib/theme';
import styles from './toast.module.css';

export interface ToastInput {
  message: string;
  action?: { label: string; onClick: () => void };
  tone?: 'default' | 'error';
}

interface ToastItem extends ToastInput {
  id: string;
  leaving?: boolean;
}

const useToastStore = create<{
  items: ToastItem[];
  close: (id: string) => void;
  dismiss: (id: string) => void;
}>()((set) => ({
  items: [],
  close: (id) =>
    set((state) => ({
      items: state.items.map((item) => (item.id === id ? { ...item, leaving: true } : item)),
    })),
  dismiss: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
}));

export function toast(input: ToastInput) {
  const id = crypto.randomUUID();
  useToastStore.setState((state) => ({
    items: [...state.items, { ...input, id }].slice(-3),
  }));
  return id;
}

function ToastView({ item }: { item: ToastItem }) {
  const close = useToastStore((state) => state.close);
  const dismiss = useToastStore((state) => state.dismiss);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(5000);
  useEffect(() => {
    if (paused || item.leaving) return;
    const started = Date.now();
    const timer = setTimeout(() => close(item.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [close, item.id, item.leaving, paused]);
  useEffect(() => {
    if (!item.leaving) return;
    const timer = setTimeout(() => dismiss(item.id), motion.base);
    return () => clearTimeout(timer);
  }, [dismiss, item.id, item.leaving]);
  return (
    <div
      className={styles.toast}
      data-tone={item.tone === 'error' ? 'error' : undefined}
      data-leaving={item.leaving || undefined}
      role="status"
      aria-live="polite"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className={styles.message}>{item.message}</span>
      {item.action && (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            item.action?.onClick();
            close(item.id);
          }}
        >
          {item.action.label}
        </button>
      )}
    </div>
  );
}

export function Toaster() {
  const items = useToastStore((state) => state.items);
  return (
    <div className={styles.viewport}>
      {items.map((item) => (
        <ToastView key={item.id} item={item} />
      ))}
    </div>
  );
}
