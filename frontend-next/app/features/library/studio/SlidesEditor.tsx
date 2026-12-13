import { Menu } from '@mantine/core';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Text as TextIcon } from '@openai/apps-sdk-ui/components/Icon';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/language';
import { IconButton } from '../../../ui/IconButton';
import {
  ArrowDownIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, EllipsisIcon, FileTextIcon,
  ImageIcon, MoreAppsIcon, PlayIcon, PlusIcon, SendIcon, SidebarCollapseIcon, SidebarIcon, TrashIcon, XmarkIcon,
} from '../../../ui/icons';
import type { SlidesDocument, StudioSlide } from './studioTypes';
import styles from './SlidesEditor.module.css';

type Props = { value: SlidesDocument; onChange: (next: SlidesDocument) => void };
type Edit = (patch: Partial<StudioSlide>) => void;

async function slideImage(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) return;
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;
    const edge = Math.max(image.width, image.height);
    // Bound the actual data URL, not the original file size. Preserve transparency if it fits.
    for (let size = Math.min(1400, edge); size > 0; size = Math.floor(size * .72)) {
      canvas.width = Math.max(1, Math.round(image.width * size / edge));
      canvas.height = Math.max(1, Math.round(image.height * size / edge));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (file.type !== 'image/jpeg') {
        const png = canvas.toDataURL('image/png');
        if (png.length <= 450_000) return png;
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#faf4f0';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      const jpeg = canvas.toDataURL('image/jpeg', .86);
      if (jpeg.length <= 450_000) return jpeg;
    }
  } finally {
    image.close();
  }
}

// One page renderer for the filmstrip, editing canvas and presentation. Scale dense
// text to the available frame rather than letting it collide with a picture.
const Page = memo(function Page({ slide, edit }: { slide: StudioSlide; edit?: Edit }) {
  const t = useLanguage();
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const paper = page.current!;
    function fit() {
      if (!paper.clientWidth) return;
      for (const field of paper.querySelectorAll<HTMLElement>('[data-field]')) {
        field.style.fontSize = '';
        if (field.scrollHeight <= field.clientHeight) continue;
        let size = parseFloat(getComputedStyle(field).fontSize);
        const minimum = paper.clientWidth * .014;
        while (size > minimum && field.scrollHeight > field.clientHeight) {
          size = Math.max(minimum, size * .9);
          field.style.fontSize = size + 'px';
        }
      }
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(paper);
    return () => observer.disconnect();
  }, [slide.title, slide.body, slide.layout, slide.image]);

  return <div className={styles.page} data-layout={slide.layout} data-image={!!slide.image || undefined} ref={page}>
    {(['title', 'body'] as const).map(field => {
      const label = field === 'title' ? t({ en: 'Slide title', zh: '幻灯片标题' }) : t({ en: 'Slide text', zh: '幻灯片正文' });
      return edit ? <textarea key={field} aria-label={label} data-field={field}
        value={slide[field]} placeholder={label}
        onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
        onChange={e => edit({ [field]: e.currentTarget.value })} />
        : <span key={field} data-field={field}>{slide[field]}</span>;
    })}
    {slide.image && <img src={slide.image} alt="" draggable={false} />}
  </div>;
});

function Presenter({ value, start, close }: { value: SlidesDocument; start: number; close: (index: number) => void }) {
  const t = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const total = value.slides.length;
  const last = index === total - 1;
  const slide = value.slides[index];
  const next = () => last ? close(index) : setIndex(index + 1);
  useEffect(() => {
    const viewer = dialog.current!;
    viewer.showModal();
    return () => viewer.close();
  }, []);
  return <dialog className={styles.presenter} ref={dialog} aria-label={value.title}
    onCancel={e => { e.preventDefault(); close(index); }}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') setIndex(Math.max(0, index - 1));
      else if (event.key === 'ArrowRight' || event.key === 'PageDown') next();
      else if (event.key === 'Home') setIndex(0);
      else if (event.key === 'End') setIndex(total - 1);
      else return;
      event.preventDefault();
    }}>
    <div className={styles.viewport}>
      <button type="button" className={styles.canvas} onClick={next}
        aria-label={[slide.title, slide.body, last ? t({ en: 'End presentation', zh: '结束演示' }) : t({ en: 'Next slide', zh: '下一页' })].join(' · ')}>
        <Page slide={slide} />
      </button>
    </div>
    <div className={styles.controls}>
      <IconButton aria-label={t({ en: 'Previous slide', zh: '上一页' })} disabled={!index}
        onClick={() => setIndex(index - 1)}><ChevronLeftIcon /></IconButton>
      <span aria-live="polite">{index + 1} / {total}</span>
      <IconButton aria-label={t({ en: 'Next slide', zh: '下一页' })} disabled={last}
        onClick={next}><ChevronRightIcon /></IconButton>
      <IconButton aria-label={t({ en: 'Close presentation', zh: '退出演示' })} onClick={() => close(index)}><XmarkIcon /></IconButton>
    </div>
  </dialog>;
}

export default function SlidesEditor({ value, onChange }: Props) {
  const t = useLanguage();
  const { slides } = value;
  const [selected, select] = useState(slides[0].id);
  const [collapsed, collapse] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const rail = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  useLayoutEffect(() => { latest.current = value; }, [value]);

  const index = Math.max(0, slides.findIndex(s => s.id === selected));
  const current = slides[index];
  const label = t({ en: 'Add slide', zh: '新建幻灯片' });
  const picture = current.image ? t({ en: 'Replace image', zh: '替换图片' }) : t({ en: 'Insert image', zh: '插入图片' });
  const notes = t({ en: 'Speaker notes', zh: '演讲者备注' });
  const count = t({ en: slides.length + (slides.length === 1 ? ' slide' : ' slides'), zh: slides.length + ' 张幻灯片' });
  const layouts = {
    title: t({ en: 'Cover', zh: '封面' }), content: t({ en: 'Content', zh: '标题和正文' }), split: t({ en: 'Split', zh: '双栏' }),
  };
  useEffect(() => {
    rail.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index, collapsed, selected]);

  function update(patch: Partial<StudioSlide>, id = current.id) {
    const deck = latest.current;
    onChange({ ...deck, slides: deck.slides.map(s => s.id === id ? { ...s, ...patch } : s) });
  }

  function add(copy = false) {
    const slide: StudioSlide = { ...(copy ? current : { layout: 'content', title: '', body: '', notes: '' }), id: crypto.randomUUID() };
    const next = slides.slice();
    next.splice(index + 1, 0, slide);
    if (copy && tooLarge({ ...value, slides: next })) return;
    onChange({ ...value, slides: next });
    select(slide.id);
  }

  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= slides.length) return;
    const next = slides.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    onChange({ ...value, slides: next });
    select(next[to].id);
  }

  function remove() {
    const next = slides.filter(s => s !== current);
    onChange({ ...value, slides: next });
    select(next[Math.min(index, next.length - 1)].id);
  }

  function tooLarge(deck: SlidesDocument) {
    if (JSON.stringify(deck).length <= 3_000_000) return false;
    setError(t({ en: 'This deck exceeds 3 MB. Remove an image first.', zh: '演示文稿超过 3 MB，请先移除部分图片。' }));
    return true;
  }

  async function insert(file: File) {
    setReading(true);
    setError('');
    const image = await slideImage(file).catch(() => undefined);
    setReading(false);
    if (!image) {
      setError(t({ en: 'Choose a valid PNG, JPEG or WebP under 20 MB.', zh: '请选择不超过 20 MB 的有效 PNG、JPEG 或 WebP 图片。' }));
      return;
    }
    const deck = latest.current;
    if (!deck.slides.some(s => s.id === current.id)) return;
    const next = deck.slides.map(s => s.id === current.id ? { ...s, image } : s);
    if (!tooLarge({ ...deck, slides: next })) onChange({ ...deck, slides: next });
  }

  return <div className={styles.editor}>
    <div className={styles.toolbar}>
      <IconButton aria-label={collapsed ? t({ en: 'Show thumbnails', zh: '显示缩略图' }) : t({ en: 'Hide thumbnails', zh: '隐藏缩略图' })}
        aria-expanded={!collapsed} onClick={() => collapse(!collapsed)}>
        {collapsed ? <SidebarIcon /> : <SidebarCollapseIcon />}
      </IconButton>
      <div className={styles.tools}>
        <IconButton title={label} aria-label={label} onClick={() => add()}><PlusIcon /></IconButton>
        <Menu position="bottom" withinPortal>
          <Menu.Target>
            <IconButton title={t({ en: 'Slide layout', zh: '幻灯片版式' })} aria-label={t({ en: 'Slide layout', zh: '幻灯片版式' })}>
              <MoreAppsIcon />
            </IconButton>
          </Menu.Target>
          <Menu.Dropdown>
            {(Object.keys(layouts) as StudioSlide['layout'][]).map(layout => <Menu.Item key={layout}
              rightSection={current.layout === layout && <CheckIcon size={16} />} onClick={() => update({ layout })}>
              {layouts[layout]}
            </Menu.Item>)}
          </Menu.Dropdown>
        </Menu>
        <IconButton className={styles.editText} title={t({ en: 'Edit text', zh: '编辑正文' })}
          aria-label={t({ en: 'Edit text', zh: '编辑正文' })}
          onClick={() => viewport.current?.querySelector<HTMLTextAreaElement>('[data-field="body"]')?.focus()}>
          <TextIcon width={20} height={20} aria-hidden />
        </IconButton>
        <IconButton title={picture} aria-label={picture} loading={reading} onClick={() => imageInput.current?.click()}>
          <ImageIcon />
        </IconButton>
        <input hidden type="file" ref={imageInput} accept="image/png,image/jpeg,image/webp"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void insert(file);
          }} />
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <IconButton aria-label={t({ en: 'Slide actions', zh: '幻灯片操作' })}><EllipsisIcon /></IconButton>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<CopyIcon size={16} />} onClick={() => add(true)}>
              {t({ en: 'Duplicate slide', zh: '复制幻灯片' })}
            </Menu.Item>
            <Menu.Item leftSection={<SendIcon size={16} />} disabled={index === 0} onClick={() => move(index, index - 1)}>
              {t({ en: 'Move up', zh: '上移' })}
            </Menu.Item>
            <Menu.Item leftSection={<ArrowDownIcon size={16} />} disabled={index === slides.length - 1} onClick={() => move(index, index + 1)}>
              {t({ en: 'Move down', zh: '下移' })}
            </Menu.Item>
            <Menu.Divider />
            {current.image && <Menu.Item leftSection={<ImageIcon size={16} />} onClick={() => update({ image: undefined })}>
              {t({ en: 'Remove image', zh: '移除图片' })}
            </Menu.Item>}
            <Menu.Item leftSection={<TrashIcon size={16} />} color="red" disabled={slides.length === 1} onClick={remove}>
              {t({ en: 'Delete slide', zh: '删除幻灯片' })}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      <Button color="primary" size="sm" pill onClick={() => setPresenting(true)} aria-label={t({ en: 'Present', zh: '演示' })}>
        <PlayIcon size={18} /><span className={styles.playText}>{t({ en: 'Present', zh: '演示' })}</span>
      </Button>
    </div>
    {error && <div className={styles.error} role="alert">{error}
      <IconButton compact aria-label={t({ en: 'Dismiss', zh: '关闭' })} onClick={() => setError('')}><XmarkIcon size={16} /></IconButton>
    </div>}
    <div className={styles.workspace}>
      {!collapsed && <aside className={styles.rail} aria-label={count}>
        <div className={styles.count}>{count}</div>
        <div ref={rail} className={styles.thumbnails} onKeyDown={e => {
          const step = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 0;
          if (!step) return;
          const position = [...e.currentTarget.children].indexOf(e.target as Element) + step;
          const target = e.currentTarget.children.item(position);
          if (!(target instanceof HTMLButtonElement)) return;
          e.preventDefault();
          target.focus();
          select(slides[position].id);
        }}>
          {slides.map((slide, position) => <button type="button" key={slide.id} className={styles.thumb}
            aria-current={index === position ? 'page' : undefined}
            aria-label={t({ en: 'Slide ' + (position + 1), zh: '第 ' + (position + 1) + ' 页' }) + ' · ' + slide.title}
            onClick={() => select(slide.id)} draggable onDragStart={e => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('application/x-socrates-slide', slide.id);
            }}
            onDragOver={e => { if (e.dataTransfer.types.includes('application/x-socrates-slide')) e.preventDefault(); }}
            onDrop={e => {
              e.preventDefault();
              const id = e.dataTransfer.getData('application/x-socrates-slide');
              move(slides.findIndex(s => s.id === id), position);
            }}>
            <span>{position + 1}</span>
            <div className={styles.preview} aria-hidden><Page slide={slide} /></div>
          </button>)}
        </div>
        <button type="button" className={styles.add} aria-label={label} onClick={() => add()}><PlusIcon size={19} /></button>
      </aside>}
      <div className={styles.stage}>
        <div ref={viewport} className={styles.viewport}>
          <div key={current.id} className={styles.canvas}><Page slide={current} edit={update} /></div>
        </div>
        <div className={styles.footer}>
          <IconButton compact disabled={!index} aria-label={t({ en: 'Previous slide', zh: '上一页' })}
            onClick={() => select(slides[index - 1].id)}><ChevronLeftIcon size={17} /></IconButton>
          <span aria-live="polite">{index + 1} / {slides.length}</span>
          <IconButton compact disabled={index === slides.length - 1} aria-label={t({ en: 'Next slide', zh: '下一页' })}
            onClick={() => select(slides[index + 1].id)}><ChevronRightIcon size={17} /></IconButton>
          <button type="button" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>
            <FileTextIcon size={16} />{notes}
          </button>
        </div>
        {notesOpen && <textarea key={current.id} className={styles.notes} aria-label={notes} placeholder={notes}
          value={current.notes} onChange={e => update({ notes: e.currentTarget.value })} />}
      </div>
    </div>
    {presenting && <Presenter value={value} start={index} close={position => {
      setPresenting(false);
      select(slides[position].id);
    }} />}
  </div>;
}
