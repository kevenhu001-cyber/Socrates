import { useRef, type ReactNode } from 'react';
import { useCopyFeedback } from '../lib/clipboard';

type FileSelectionProps = {
  accept?: string;
  children: (props: { onClick: () => void }) => ReactNode;
} & (
  | { multiple: true; onChange: (files: File[]) => void }
  | { multiple?: false; onChange: (file: File | null) => void }
);

export function FilePicker(props: FileSelectionProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      {props.children({ onClick: () => input.current?.click() })}
      <input
        ref={input}
        type="file"
        hidden
        accept={props.accept}
        multiple={props.multiple}
        onChange={(event) => {
          const control = event.currentTarget;
          const files = Array.from(control.files ?? []);
          control.value = '';
          if (props.multiple) props.onChange(files);
          else props.onChange(files[0] ?? null);
        }}
      />
    </>
  );
}

export function CopyAction({
  value, children,
}: { value: string; children: (state: { copied: boolean; copy: () => void }) => ReactNode }) {
  const { status, copy } = useCopyFeedback();
  return children({ copied: status === 'copied', copy: () => void copy(value) });
}
