import { useState } from 'react';
import { faviconUrlOf, monogramOf } from '@socrates/core/toolCardModel';

/** A changed origin has an independent loading lifecycle. Returning to a
 * previous origin must not reuse an old load/error flag or briefly hide the
 * placeholder before the new image actually decodes. */
function Favicon({
  src,
  monogram,
  imageClassName,
}: {
  src: string;
  monogram: string;
  imageClassName?: string;
}) {
  const [status, setStatus] = useState<'pending' | 'loaded' | 'failed'>('pending');
  return (
    <>
      {status !== 'loaded' && <span>{monogram}</span>}
      {status !== 'failed' && (
        <img
          className={imageClassName}
          src={src}
          alt=""
          style={status === 'loaded' ? undefined : { position: 'absolute', visibility: 'hidden' }}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('failed')}
        />
      )}
    </>
  );
}

/** Shared source avatar: stable dimensions and a host monogram on image failure. */
export function SourceAvatar({
  url,
  host,
  className,
  imageClassName,
  testId,
}: Readonly<{
  url: string;
  host: string;
  className: string;
  imageClassName?: string;
  testId?: string;
}>) {
  const src = faviconUrlOf(url);
  const monogram = monogramOf(host);
  return (
    <span
      className={className}
      style={{ position: 'relative' }}
      title={host}
      aria-hidden="true"
      data-testid={testId}
    >
      {src ? (
        <Favicon key={src} src={src} monogram={monogram} imageClassName={imageClassName} />
      ) : (
        <span>{monogram}</span>
      )}
    </span>
  );
}
