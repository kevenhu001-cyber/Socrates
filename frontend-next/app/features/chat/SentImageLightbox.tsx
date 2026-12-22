import { Menu, VisuallyHidden } from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { useReducedMotion } from '@mantine/hooks';
import { useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '../../lib/language';
import { motion } from '../../lib/theme';
import { IconButton } from '../../ui/IconButton';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  PhotosIcon,
  XmarkIcon,
} from '../../ui/icons';
import styles from './sentImageLightbox.module.css';

export interface SentImage {
  key: string;
  name: string;
  src: string;
  download: string;
}

const zoomChoices = ['fit', 0.5, 1, 1.5, 2] as const;
type Zoom = (typeof zoomChoices)[number];

function ImageStage({ image, zoom }: { image: SentImage; zoom: Zoom }) {
  const t = useLanguage();
  const view = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);

  // Center newly enlarged content. The photo can still be panned by dragging,
  // scrolling, or swiping natively when its actual size exceeds the stage.
  useLayoutEffect(() => {
    const el = view.current;
    if (el && size)
      el.scrollTo((el.scrollWidth - el.clientWidth) / 2, (el.scrollHeight - el.clientHeight) / 2);
  }, [size, zoom]);

  return (
    <div
      ref={view}
      className={styles.viewport}
      tabIndex={0}
      aria-label={image.name}
      onPointerDown={(event) => {
        const el = event.currentTarget;
        if (
          event.pointerType !== 'mouse' ||
          event.button !== 0 ||
          !(event.target instanceof HTMLImageElement) ||
          (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)
        )
          return;
        event.preventDefault();
        el.setPointerCapture(event.pointerId);
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          left: el.scrollLeft,
          top: el.scrollTop,
        };
        el.dataset.dragging = '';
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const { x, y, left, top } = drag.current;
        event.currentTarget.scrollTo(left + x - event.clientX, top + y - event.clientY);
      }}
      onLostPointerCapture={(event) => {
        drag.current = null;
        delete event.currentTarget.dataset.dragging;
      }}
    >
      {failed ? (
        <div className={styles.status} role="status">
          {t({ en: 'This image couldn’t be displayed.', zh: '无法显示此图像。' })}
          <button type="button" className={styles.pill} onClick={() => setFailed(false)}>
            {t({ en: 'Retry', zh: '重试' })}
          </button>
        </div>
      ) : (
        <div className={styles.canvas}>
          {!size && (
            <div className={styles.progress} role="status">
              {t({ en: 'Loading image', zh: '正在加载图像' })}
            </div>
          )}
          <img
            draggable={false}
            className={styles.image}
            src={image.src}
            alt={image.name}
            decoding="async"
            data-ready={size ? '' : undefined}
            data-zoom={zoom !== 'fit' ? '' : undefined}
            style={
              size
                ? {
                    width:
                      zoom === 'fit'
                        ? `min(100cqw, ${(size.width * 100) / size.height}cqh)`
                        : size.width * zoom,
                  }
                : undefined
            }
            onLoad={({ currentTarget }) =>
              setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })
            }
            onError={() => {
              setSize(undefined);
              setFailed(true);
            }}
          />
        </div>
      )}
    </div>
  );
}

export default function SentImageLightbox({
  images,
  initialIndex,
  opened,
  onClose,
  onExited,
}: {
  images: readonly SentImage[];
  initialIndex: number;
  opened: boolean;
  onClose: () => void;
  onExited: () => void;
}) {
  const t = useLanguage();
  const reduced = useReducedMotion();
  const closeButton = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [menu, setMenu] = useState<'images' | 'zoom'>();
  const image = images[index];
  const multiple = images.length > 1;
  const fit = t({ en: 'Fit to window', zh: '适应窗口' });
  const close = t({ en: 'Close image viewer', zh: '关闭图像预览' });
  const download = t({ en: 'Download image', zh: '下载图像' });
  const previous = t({ en: 'Previous image', zh: '上一张图像' });
  const next = t({ en: 'Next image', zh: '下一张图像' });
  const zoomText = (value: Zoom) => (value === 'fit' ? fit : `${Math.round(value * 100)}%`);
  const select = (position: number) => {
    if (position < 0 || position >= images.length || position === index) return;
    const source = document.activeElement;
    setZoom('fit');
    setIndex(position);
    requestAnimationFrame(() => {
      if (source && !source.isConnected && document.activeElement === document.body)
        closeButton.current?.focus();
    });
  };

  return (
    <Modal.Root
      fullScreen
      opened={opened}
      onClose={onClose}
      onExitTransitionEnd={onExited}
      closeOnClickOutside={false}
      closeOnEscape={!menu}
      returnFocus={false}
      zIndex="var(--sc-z-lightbox)"
      transitionProps={{ transition: 'fade', duration: reduced ? 0 : motion.overlay }}
    >
      <Modal.Overlay backgroundOpacity={0.9} blur={2} />
      <Modal.Content
        className={styles.dialog}
        style={{ backgroundColor: 'transparent', border: 0, boxShadow: 'none' }}
      >
        <div
          className={styles.frame}
          onKeyDown={(event) => {
            if (
              menu ||
              event.altKey ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.nativeEvent.isComposing
            )
              return;
            if (!multiple || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
            event.preventDefault();
            select(index + (event.key === 'ArrowRight' ? 1 : -1));
          }}
        >
          <VisuallyHidden>
            <Modal.Title>{t({ en: 'Image viewer', zh: '图像预览' })}</Modal.Title>
          </VisuallyHidden>
          <header className={styles.toolbar}>
            {multiple ? (
              <Menu
                withinPortal={false}
                position="bottom-start"
                offset={7}
                width={232}
                opened={menu === 'images'}
                onChange={(open) => setMenu(open ? 'images' : undefined)}
              >
                <Menu.Target>
                  <button
                    type="button"
                    className={styles.pill}
                    title={image.name}
                    aria-label={t({ en: 'Images in this message', zh: '此消息中的图像' })}
                  >
                    <PhotosIcon size={18} />
                    {t({ en: 'Images', zh: '图像' })}
                    <ChevronDownIcon size={14} />
                  </button>
                </Menu.Target>
                <Menu.Dropdown className={styles.menu}>
                  {images.map((item, position) => (
                    <Menu.Item
                      key={item.key}
                      title={item.name}
                      data-current={position === index || undefined}
                      onClick={() => select(position)}
                      rightSection={position === index ? <CheckIcon size={16} /> : null}
                    >
                      {item.name}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
            ) : (
              <span className={styles.pill} title={image.name}>
                <PhotosIcon size={18} />
                {t({ en: 'Image', zh: '图像' })}
              </span>
            )}
            <div className={styles.actions}>
              <Menu
                withinPortal={false}
                position="bottom-end"
                offset={7}
                width={160}
                opened={menu === 'zoom'}
                onChange={(open) => setMenu(open ? 'zoom' : undefined)}
              >
                <Menu.Target>
                  <button
                    type="button"
                    className={styles.pill}
                    aria-label={t({ en: 'Zoom: ' + zoomText(zoom), zh: '缩放：' + zoomText(zoom) })}
                  >
                    <span className={styles.zoomText}>{zoomText(zoom)}</span>
                    <ChevronDownIcon size={14} />
                  </button>
                </Menu.Target>
                <Menu.Dropdown className={styles.menu}>
                  {zoomChoices.map((value) => (
                    <Menu.Item
                      key={value}
                      data-current={value === zoom || undefined}
                      rightSection={value === zoom ? <CheckIcon size={16} /> : null}
                      onClick={() => setZoom(value)}
                    >
                      {zoomText(value)}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
              <a
                className={styles.circle}
                title={download}
                aria-label={download}
                href={image.download}
                download={image.name}
              >
                <DownloadIcon size={19} />
              </a>
              <IconButton
                ref={closeButton}
                data-autofocus
                className={styles.circle}
                title={close}
                aria-label={close}
                onClick={onClose}
              >
                <XmarkIcon size={19} />
              </IconButton>
            </div>
          </header>
          <div className={styles.stage}>
            <ImageStage key={image.key} image={image} zoom={zoom} />
            {index > 0 && (
              <IconButton
                className={`${styles.circle} ${styles.previous}`}
                title={previous}
                aria-label={previous}
                onClick={() => select(index - 1)}
              >
                <ChevronLeftIcon size={22} />
              </IconButton>
            )}
            {index < images.length - 1 && (
              <IconButton
                className={`${styles.circle} ${styles.next}`}
                title={next}
                aria-label={next}
                onClick={() => select(index + 1)}
              >
                <ChevronRightIcon size={22} />
              </IconButton>
            )}
          </div>
          {multiple && (
            <div className={styles.counter} role="status" aria-atomic="true">
              <VisuallyHidden>{image.name}: </VisuallyHidden>
              {index + 1} / {images.length}
            </div>
          )}
        </div>
      </Modal.Content>
    </Modal.Root>
  );
}
