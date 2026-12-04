import { useEffect, useLayoutEffect, useState, useCallback, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons/Icon';
import { Button as BaseButton } from '../ui/Button';
import { MathText } from '../rn/useInlineMath';
import { setModalOpen } from '../../ui/modalA11y';
import { copyText } from '../ui/clipboard';
import { useCopyFeedback, type CopyFeedback } from '../ui/useCopyFeedback';
import { i18n } from '../../ui/legacyI18n.ts';

export interface LightboxImageItem {
  src: string;
  alt?: string;
  caption?: string;
  title?: string;
  sourceUrl?: string;
}

interface ImageLightboxProps {
  images: LightboxImageItem[];
  initialIndex?: number;
  open: boolean;
  onClose: () => void;
}

function useLightboxKeyboardNav({
  open,
  onClose,
  handlePrev,
  handleNext,
  handleZoomIn,
  handleZoomOut,
  handleResetZoom,
}: {
  open: boolean;
  onClose: () => void;
  handlePrev: () => void;
  handleNext: () => void;
  handleZoomIn: () => void;
  handleZoomOut: () => void;
  handleResetZoom: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        !['Escape', 'ArrowLeft', 'ArrowRight', '+', '=', '-', '0'].includes(e.key)
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') handlePrev();
      else if (e.key === 'ArrowRight') handleNext();
      else if (e.key === '+' || e.key === '=') handleZoomIn();
      else if (e.key === '-') handleZoomOut();
      else if (e.key === '0') handleResetZoom();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onClose, handlePrev, handleNext, handleZoomIn, handleZoomOut, handleResetZoom]);
}

interface LightboxToolbarProps {
  imagesCount: number;
  currentIndex: number;
  currentImage: LightboxImageItem;
  zoom: number;
  copyState: CopyFeedback;
  handleZoomIn: () => void;
  handleZoomOut: () => void;
  handleResetZoom: () => void;
  handleCopy: () => void;
  onClose: () => void;
}

function LightboxToolbar({
  imagesCount,
  currentIndex,
  currentImage,
  zoom,
  copyState,
  handleZoomIn,
  handleZoomOut,
  handleResetZoom,
  handleCopy,
  onClose,
}: LightboxToolbarProps) {
  const title =
    currentImage.title || currentImage.alt || i18n('intui.imagePreview', 'Image preview');
  const copyLabel =
    copyState === 'copied'
      ? i18n('message.copied', 'Copied')
      : copyState === 'failed'
        ? i18n('clipboard.failed', 'Copy failed')
        : i18n('intui.copyImageLink', 'Copy image link');
  return (
    <div className="intui-lightbox-toolbar">
      <div className="intui-lightbox-meta">
        {imagesCount > 1 && (
          <span className="intui-lightbox-counter">
            {currentIndex + 1} / {imagesCount}
          </span>
        )}
        <span className="intui-lightbox-title">
          <MathText text={title} />
        </span>
      </div>

      <div className="intui-lightbox-actions">
        <BaseButton
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleZoomOut}
          disabled={zoom <= 0.6}
          aria-label={i18n('docPreview.zoomOut', 'Zoom out')}
          title={i18n('docPreview.zoomOut', 'Zoom out')}
        >
          <span>−</span>
        </BaseButton>
        <span className="intui-lightbox-zoom-level">{Math.round(zoom * 100)}%</span>
        <BaseButton
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleZoomIn}
          disabled={zoom >= 3}
          aria-label={i18n('docPreview.zoomIn', 'Zoom in')}
          title={i18n('docPreview.zoomIn', 'Zoom in')}
        >
          <span>+</span>
        </BaseButton>
        <BaseButton
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleResetZoom}
          disabled={zoom === 1}
          aria-label={i18n('intui.resetZoom', 'Reset zoom')}
          title={i18n('intui.resetZoom', 'Reset zoom')}
        >
          1:1
        </BaseButton>

        <BaseButton
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleCopy}
          aria-label={copyLabel}
          title={copyLabel}
          className={copyState === 'failed' ? 'intui-lightbox-copy-failed' : undefined}
        >
          <Icon name={copyState === 'copied' ? 'copyCheck' : 'copy'} size={18} />
          <span className="sr-only" aria-live="polite">
            {copyLabel}
          </span>
        </BaseButton>

        {currentImage.sourceUrl && (
          <a
            href={currentImage.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="intui-lightbox-link-btn"
            title={i18n('intui.imageSource', 'Image source')}
          >
            {i18n('intui.imageSource', 'Image source')}
          </a>
        )}

        <BaseButton
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClose}
          aria-label={i18n('common.close', 'Close')}
          className="intui-lightbox-close"
        >
          <Icon name="close" size={16} />
        </BaseButton>
      </div>
    </div>
  );
}

interface LightboxImageStageProps {
  currentImage: LightboxImageItem;
  imagesCount: number;
  zoom: number;
  handlePrev: () => void;
  handleNext: () => void;
  onClose: () => void;
}

function LightboxImageStage({
  currentImage,
  imagesCount,
  zoom,
  handlePrev,
  handleNext,
  onClose,
}: LightboxImageStageProps) {
  return (
    <div
      className="intui-lightbox-content"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {imagesCount > 1 && (
        <BaseButton
          type="button"
          variant="plain"
          className="intui-lightbox-nav intui-lightbox-prev"
          onClick={handlePrev}
          aria-label={i18n('intui.previousImage', 'Previous image')}
        >
          <Icon name="chevronLeft" size={20} />
        </BaseButton>
      )}

      <div className="intui-lightbox-img-wrapper" style={{ transform: `scale(${zoom})` }}>
        <img
          src={currentImage.src}
          alt={currentImage.alt || currentImage.caption || ''}
          referrerPolicy="no-referrer"
          draggable={false}
        />
      </div>

      {imagesCount > 1 && (
        <BaseButton
          type="button"
          variant="plain"
          className="intui-lightbox-nav intui-lightbox-next"
          onClick={handleNext}
          aria-label={i18n('intui.nextImage', 'Next image')}
        >
          <Icon name="chevronRight" size={20} />
        </BaseButton>
      )}
    </div>
  );
}

export function ImageLightbox({ images, initialIndex = 0, open, onClose }: ImageLightboxProps) {
  const [selection, setSelection] = useState(() => ({
    src: images[initialIndex]?.src,
    index: initialIndex,
  }));
  const matchingIndex = images.findIndex((image) => image.src === selection.src);
  const currentIndex =
    matchingIndex >= 0 ? matchingIndex : Math.max(0, Math.min(selection.index, images.length - 1));
  const currentImage = images[currentIndex];
  const hasImage = Boolean(currentImage);
  useLayoutEffect(() => {
    if (currentImage && matchingIndex < 0)
      setSelection({ src: currentImage.src, index: currentIndex });
  }, [currentImage, currentIndex, matchingIndex]);
  const [zoomState, setZoomState] = useState<{ src?: string; value: number }>({
    src: currentImage?.src,
    value: 1,
  });
  const zoom = zoomState.src === currentImage?.src ? zoomState.value : 1;
  const setZoom = useCallback(
    (update: (previous: number) => number) => {
      setZoomState((previous) => ({
        src: currentImage?.src,
        value:
          Math.round(update(previous.src === currentImage?.src ? previous.value : 1) * 10) / 10,
      }));
    },
    [currentImage?.src],
  );
  const dialogRef = useRef<HTMLDivElement>(null);
  const modalId = useId();
  const { state: copyState, copy: handleCopy } = useCopyFeedback(async () => {
    if (!currentImage?.src) return false;
    return copyText(new URL(currentImage.src, document.baseURI).href);
  }, currentImage?.src);

  useEffect(() => {
    if (!open || !hasImage) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (!dialog) return;
    setModalOpen(modalId, true, opener, { focusManaged: true });
    dialog.querySelector<HTMLElement>('.intui-lightbox-close')?.focus({ preventScroll: true });
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      setModalOpen(modalId, false);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, hasImage, modalId]);

  const navigate = useCallback(
    (direction: number) => {
      if (images.length <= 1) return;
      setSelection((previous) => {
        const match = images.findIndex((image) => image.src === previous.src);
        const index = match >= 0 ? match : Math.max(0, Math.min(previous.index, images.length - 1));
        const next = (index + direction + images.length) % images.length;
        return { src: images[next].src, index: next };
      });
      setZoomState({ src: undefined, value: 1 });
    },
    [images],
  );
  const handlePrev = useCallback(() => navigate(-1), [navigate]);
  const handleNext = useCallback(() => navigate(1), [navigate]);
  const handleZoomIn = useCallback(() => setZoom((prev) => Math.min(prev + 0.3, 3)), [setZoom]);
  const handleZoomOut = useCallback(() => setZoom((prev) => Math.max(prev - 0.3, 0.6)), [setZoom]);
  const handleResetZoom = useCallback(() => setZoom(() => 1), [setZoom]);

  useLightboxKeyboardNav({
    open: open && hasImage,
    onClose,
    handlePrev,
    handleNext,
    handleZoomIn,
    handleZoomOut,
    handleResetZoom,
  });

  if (!open || !currentImage) return null;

  return createPortal(
    <div
      ref={dialogRef}
      className="intui-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={
        currentImage.title ||
        currentImage.caption ||
        currentImage.alt ||
        i18n('intui.imagePreview', 'Image preview')
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <LightboxToolbar
        imagesCount={images.length}
        currentIndex={currentIndex}
        currentImage={currentImage}
        zoom={zoom}
        copyState={copyState}
        handleZoomIn={handleZoomIn}
        handleZoomOut={handleZoomOut}
        handleResetZoom={handleResetZoom}
        handleCopy={handleCopy}
        onClose={onClose}
      />

      <LightboxImageStage
        currentImage={currentImage}
        imagesCount={images.length}
        zoom={zoom}
        handlePrev={handlePrev}
        handleNext={handleNext}
        onClose={onClose}
      />

      {currentImage.caption &&
        currentImage.caption !== (currentImage.title || currentImage.alt) && (
          <div className="intui-lightbox-caption">
            <MathText text={currentImage.caption} />
          </div>
        )}
    </div>,
    document.body,
  );
}

export default ImageLightbox;
