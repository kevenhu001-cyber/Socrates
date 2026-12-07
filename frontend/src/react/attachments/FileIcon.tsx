import { getFileExtensionIcon } from './fileIcons';

export function FileIcon({ ext }: { ext: string }) {
  // The resolver selects static SVGs; the user-controlled extension is only a lookup key.
  return (
    <span
      aria-hidden="true"
      className="shared-file-type-icon"
      dangerouslySetInnerHTML={{ __html: getFileExtensionIcon(ext) }}
    />
  );
}
