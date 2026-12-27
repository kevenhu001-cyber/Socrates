import { Button } from '@heroui/react/button';
import { Disclosure } from '@heroui/react/disclosure';
import { Popover } from '@heroui/react/popover';
import { Toolbar } from '@heroui/react/toolbar';
import { Typography } from '@heroui/react/typography';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { Alert } from '../../ui/Alert';
import { EmptyState } from '../../ui/EmptyState';
import { Textarea, TextInput } from '../../ui/Fields';
import { IconButton } from '../../ui/IconButton';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GlobeIcon,
  MoreActionsIcon,
  PencilIcon,
  ReloadIcon,
} from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import { useModels } from './models';
import { browserCommand, runBrowserTask, watchBrowser, type Frame } from './browserAgent';
import type { AnnotationSource } from './PreviewAnnotation';
import styles from './workbench.module.css';

function destinationUrl(input: string) {
  const term = input.trim();
  if (!term || term.includes('@') || /^(localhost|127\.|0\.)/i.test(term)) return;
  if (/^[a-z][\w+.-]*:/i.test(term) || /^[^\s/]+\.[^\s/]+(?:\/.*)?$/.test(term))
    return httpsAddress(term);
  return 'https://www.bing.com/search?q=' + encodeURIComponent(term);
}

function httpsAddress(input: string) {
  const value = input.trim();
  if (!value || (/^[a-z][\w+.-]*:\/\//i.test(value) && !/^https:\/\//i.test(value))) return;
  try {
    const url = new URL(/^https:\/\//i.test(value) ? value : 'https://' + value);
    if (url.protocol === 'https:' && url.hostname.includes('.') && !url.port && !url.username && !url.password) return url.href;
  } catch {
    /* empty-catch: intentional — report malformed input through the address field */
  }
}

interface Session {
  id: string;
  revision: number;
}
interface Approval {
  label: string;
  accept: () => void;
}

export default function LiveBrowser({
  destination,
  annotate,
  read,
}: {
  destination: { url: string };
  annotate: (source: AnnotationSource, origin?: Element) => void;
  read: (url: string) => void;
}) {
  const t = useLanguage();
  const { model } = useModels();
  const [addressDraft, setAddress] = useState<string | null>(null);
  const [invalidAddress, setInvalidAddress] = useState(false);
  const [session, setSession] = useState<Session>();
  const current = useRef<Session | undefined>(undefined);
  const [frame, setFrame] = useState<Frame>();
  const requestedUrl = useRef<string>(undefined);
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState(false);
  const [input, setInput] = useState('');
  const [task, setTask] = useState('');
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState('');
  const [approval, setApproval] = useState<Approval>();
  const [target, setTarget] = useState<{ x: number; y: number; label: string }>();
  const agent = useRef<AbortController | undefined>(undefined);
  const alive = useRef(true);
  const manual = useRef(Promise.resolve(true));
  const screen = useRef<HTMLDivElement>(null);
  const failed = t({
    en: 'Action failed. Check the page and try again.',
    zh: '操作失败，请检查页面后重试。',
  });
  const disconnected = t({
    en: 'Session ended. Open the site again.',
    zh: '浏览器会话已结束，请重新打开。',
  });
  const takeLabel = t({ en: 'Take control', zh: '立即接管' });
  const ai = step !== 0;
  const address = addressDraft ?? frame?.url ?? destination.url;
  const viewportWidth = frame?.width ?? 960;
  const viewportHeight = frame?.height ?? 640;
  const stage = useRef<HTMLDivElement>(null);
  const addressInput = useRef<HTMLInputElement>(null);
  const keyboard = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const loaded = useRef<typeof destination>(undefined);
  const annotateLabel = t({ en: 'Annotate page', zh: '标注网页' });
  const back = t({ en: 'Back', zh: '后退' });
  const forward = t({ en: 'Forward', zh: '前进' });
  const reload = t({ en: 'Reload', zh: '刷新' });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      agent.current?.abort();
      if (current.current)
        void browserCommand({ op: 'close', id: current.current.id }).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const { id } = session;
    let latestUrl: string | undefined;
    function end() {
      if (controller.signal.aborted || current.current?.id !== id) return;
      agent.current?.abort();
      agent.current = undefined;
      current.current = undefined;
      setStep(0);
      setApproval(undefined);
      setTarget(undefined);
      setSession(undefined);
      setFrame(undefined);
      const lastAddress = latestUrl;
      if (lastAddress) setAddress((value) => value ?? lastAddress);
      setStatus(disconnected);
      setFailure(true);
    }
    void watchBrowser(id, controller.signal, (next) => {
      latestUrl = next.url;
      setFrame(next);
      if (requestedUrl.current === undefined) return;
      const requested = requestedUrl.current;
      requestedUrl.current = undefined;
      setAddress((value) => (value === requested ? null : value));
    }).then(end, end);
    return () => controller.abort();
  }, [session, disconnected]);

  async function open(value = address) {
    if (opening || ai) return;
    const url = destinationUrl(value);
    if (!url || url.length > 2000) {
      setInvalidAddress(true);
      return;
    }
    setInvalidAddress(false);
    setOpening(true);
    setStatus('');
    if (session) {
      try {
        if (await send({ op: 'navigate', url })) setAddress(null);
      } finally {
        setOpening(false);
      }
      return;
    }
    try {
      const result = await browserCommand<Session>({ op: 'start', url });
      if (!result.id) throw new Error('No browser session');
      if (!alive.current)
        return void browserCommand({ op: 'close', id: result.id }).catch(() => undefined);
      current.current = result;
      setSession(result);
      requestedUrl.current = url;
      setAddress(url);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      setFailure(true);
      setStatus(
        code === 'BROWSER_OFFLINE'
          ? t({
              en: 'The remote browser is unavailable. Use the readable page view or try again later.',
              zh: '远程浏览器暂不可用，可返回阅读网页正文，或稍后重试。',
            })
          : code === 'SESSION_LIMIT'
            ? t({
                en: 'Close the other browser session first.',
                zh: '会话已达上限，请先关闭其他浏览器会话。',
              })
            : t({
                en: 'Could not open the page. Check the public HTTPS address and try again.',
                zh: '无法打开网页，请检查公开 HTTPS 地址后重试。',
              }),
      );
    } finally {
      setOpening(false);
    }
  }

  function send(command: object) {
    if (!session || agent.current || ai) return Promise.resolve(false);
    setStatus('');
    manual.current = manual.current
      .then(async () => {
        if (current.current?.id !== session.id) return false;
        await browserCommand({ id: session.id, ...command });
        return true;
      })
      .catch(() => {
        if (current.current?.id === session.id) {
          setFailure(true);
          setStatus(failed);
        }
        return false;
      });
    return manual.current;
  }

  const openDestination = useEffectEvent((url: string) => {
    setAddress(url);
    void open(url);
  });
  useEffect(() => {
    if (!destination.url || loaded.current === destination || opening || ai) return;
    loaded.current = destination;
    openDestination(destination.url);
  }, [destination, opening, ai]);

  // Old workers omit frame dimensions and use a fixed 960 by 640 viewport.
  const resizable = Boolean(frame?.width && frame.height);
  const resize = useEffectEvent((width: number, height: number) => {
    if (width !== viewportWidth || height !== viewportHeight)
      void send({ op: 'resize', width, height });
  });
  useEffect(() => {
    const node = stage.current;
    if (!node || !resizable || ai || opening) return;
    let timer: number | undefined;
    const observer = new ResizeObserver(([entry]) => {
      window.clearTimeout(timer);
      if (!entry || !entry.contentRect.width || !entry.contentRect.height) return;
      const { width, height } = entry.contentRect;
      timer = window.setTimeout(() => {
        resize(Math.min(1440, Math.max(320, Math.round(width))),
          Math.min(1080, Math.max(240, Math.round(height))));
      }, 160);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [resizable, ai, opening]);

  const scrollPage = useEffectEvent((delta: number) => {
    if (!ai && !opening) void send({ op: 'scroll', delta });
  });
  const canScroll = !!frame && !ai && !opening;
  useEffect(() => {
    const element = screen.current;
    if (!canScroll || !element) return;
    let timer: number | undefined;
    let delta = 0;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      delta +=
        event.deltaY * (event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? element?.clientHeight || 640 : 1);
      schedule();
    }
    function schedule() {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        const amount = Math.max(-640, Math.min(640, Math.round(delta)));
        if (amount) scrollPage(amount);
        delta = 0;
        timer = undefined;
      }, 75);
    }
    let lastY = 0;
    function startTouch(event: TouchEvent) {
      lastY = event.touches[0]?.clientY ?? 0;
    }
    function moveTouch(event: TouchEvent) {
      if (event.touches.length !== 1) return;
      const y = event.touches[0]!.clientY;
      event.preventDefault();
      delta += lastY - y;
      lastY = y;
      schedule();
    }
    element.addEventListener('touchstart', startTouch, { passive: true });
    element.addEventListener('touchmove', moveTouch, { passive: false });
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('touchstart', startTouch);
      element.removeEventListener('touchmove', moveTouch);
      element.removeEventListener('wheel', wheel);
      window.clearTimeout(timer);
    };
  }, [canScroll]);

  async function take(message = '') {
    if (!session || !agent.current) return;
    agent.current.abort();
    agent.current = undefined;
    setApproval(undefined);
    setTarget(undefined);
    setStep(-1);
    try {
      const { revision } = await browserCommand<{ revision: number }>({
        id: session.id,
        op: 'take',
      });
      if (current.current?.id === session.id) {
        current.current.revision = revision;
        setFailure(false);
        setStatus(message || t({ en: 'You have control.', zh: '已切换至手动操作。' }));
      }
    } catch {
      setFailure(true);
      setStatus(disconnected);
      void browserCommand({ op: 'close', id: session.id }).catch(() => undefined);
      current.current = undefined;
      setSession(undefined);
      setFrame(undefined);
    } finally {
      setStep(0);
    }
  }

  async function run() {
    if (!model || !session || !task.trim() || agent.current || ai || opening) return;
    const controller = new AbortController();
    agent.current = controller;
    setStep(1);
    setStatus('');
    try {
      await manual.current;
      controller.signal.throwIfAborted();
      const message = await runBrowserTask({
        id: session.id,
        revision: session.revision,
        task: task.trim(),
        providerId: model.id,
        signal: controller.signal,
        progress: setStep,
        highlight: setTarget,
        confirm: (control, value) =>
          new Promise((resolve, reject) => {
            controller.signal.throwIfAborted();
            controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {
              once: true,
            });
            setApproval({
              label: [control.label, value].filter(Boolean).join(' · '),
              accept: resolve,
            });
          }),
      });
      if (!controller.signal.aborted) await take(message);
    } catch {
      if (!controller.signal.aborted)
        await take(
          t({
            en: 'AI paused. Check the page and continue manually.',
            zh: 'AI 已暂停，请检查页面并手动继续。',
          }),
        );
    }
  }

  const addressLabel = t({ en: 'Public HTTPS address', zh: '公开 HTTPS 网址' });
  const insertLabel = t({ en: 'Text to type on the page', zh: '要输入到网页的文字' });
  const scrollUp = t({ en: 'Scroll up', zh: '向上滚动' });
  const scrollDown = t({ en: 'Scroll down', zh: '向下滚动' });
  const screenLabel = t({ en: 'Browser viewport', zh: '浏览器画面' });
  const readUrl = !session && failure && status ? destinationUrl(address) : undefined;
  return (
    <div
      className={styles.live}
      data-idle={!session && !opening || undefined}
      onKeyDown={(event) => {
        if (!ai && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
          event.preventDefault();
          addressInput.current?.focus();
          addressInput.current?.select();
        }
      }}
    >
      <div className={styles.browserBar}>
        {session && (
          <Toolbar
            className={styles.browserControls}
            aria-label={t({ en: 'Browser navigation', zh: '浏览器导航' })}
          >
            <IconButton
              compact
              type="button"
              isDisabled={ai || opening}
              label={back}
              tooltip={back}
              onPress={() => {
                setAddress(null);
                void send({ op: 'back' });
              }}
            >
              <ChevronLeftIcon size={18} />
            </IconButton>
            <IconButton
              compact
              type="button"
              isDisabled={ai || opening}
              label={forward}
              tooltip={forward}
              onPress={() => {
                setAddress(null);
                void send({ op: 'forward' });
              }}
            >
              <ChevronRightIcon size={18} />
            </IconButton>
            <IconButton
              compact
              type="button"
              isDisabled={ai || opening}
              label={reload}
              tooltip={reload}
              onPress={() => {
                setAddress(null);
                void send({ op: 'reload' });
              }}
            >
              <ReloadIcon size={17} />
            </IconButton>
          </Toolbar>
        )}
        <form
          className={styles.addressForm}
          onSubmit={(event) => {
            event.preventDefault();
            void open();
          }}
        >
          <TextInput
            flex={1}
            miw={0}
            variant="secondary"
            className={styles.address}
            ref={addressInput}
            aria-label={addressLabel}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                event.stopPropagation();
                setAddress(null);
                setInvalidAddress(false);
                screen.current?.focus();
              }
            }}
            autoFocus
            aria-invalid={invalidAddress || undefined}
            invalid={invalidAddress}
            placeholder={t({ en: 'Search Bing or enter a website', zh: '搜索必应或输入网址' })}
            disabled={ai || opening}
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            maxLength={2000}
            value={address}
            onChange={(event) => {
              setAddress(event.currentTarget.value);
              setInvalidAddress(false);
            }}
          />
          <IconButton
            compact
            label={t({ en: 'Go', zh: '打开' })}
            type="submit"
            isDisabled={ai || !address.trim()}
            isPending={opening}
          >
            <ChevronRightIcon size={17} />
          </IconButton>
        </form>
        {frame && (
          <div className={styles.browserTools}>
            <IconButton
              compact
              label={annotateLabel}
              tooltip={annotateLabel}
              isDisabled={ai || opening}
              onPress={(event) =>
                annotate(
                  {
                    label: frame.url,
                    browser: true,
                    image: 'data:image/jpeg;base64,' + frame.image,
                  },
                  event.target,
                )
              }
            >
              <PencilIcon size={17} />
            </IconButton>
            <Popover>
              <Button
                variant="ghost"
                size="sm"
                isIconOnly
                aria-label={t({ en: 'Browser tools', zh: '浏览器工具' })}
                isDisabled={ai || opening}
                render={(attributes) => (
                  <button {...attributes} title={t({ en: 'Browser tools', zh: '浏览器工具' })} />
                )}
              >
                <MoreActionsIcon size={17} />
              </Button>
              <Popover.Content placement="bottom end" className={styles.toolsPopover}>
                <Popover.Dialog className={styles.toolsDialog}>
                  <Popover.Heading>{t({ en: 'Browser tools', zh: '浏览器工具' })}</Popover.Heading>
                  <Toolbar
                    className={styles.browserControls}
                    aria-label={t({ en: 'Page scrolling', zh: '网页滚动' })}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => void send({ op: 'scroll', delta: -440 })}
                    >
                      <ArrowUpIcon size={16} />
                      {scrollUp}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => void send({ op: 'scroll', delta: 440 })}
                    >
                      <ArrowDownIcon size={16} />
                      {scrollDown}
                    </Button>
                  </Toolbar>
                  <Disclosure>
                    <Disclosure.Heading>
                      <Button slot="trigger" variant="ghost" size="sm">
                        {t({ en: 'Type and press keys', zh: '文字输入与按键' })}
                        <Disclosure.Indicator />
                      </Button>
                    </Disclosure.Heading>
                    <Disclosure.Content>
                      <Disclosure.Body className={styles.browserOptions}>
                        <form
                          className={styles.search}
                          onSubmit={(event) => {
                            event.preventDefault();
                            const text = input;
                            if (text)
                              void send({ op: 'type', text }).then((sent) => {
                                if (sent) setInput((value) => (value === text ? '' : value));
                              });
                          }}
                        >
                          <TextInput
                            flex={1}
                            miw={0}
                            autoComplete="off"
                            value={input}
                            maxLength={2000}
                            aria-label={insertLabel}
                            placeholder={t({
                              en: 'Click a field, then type here',
                              zh: '先点网页输入框，再在此输入',
                            })}
                            onChange={(event) => setInput(event.currentTarget.value)}
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            type="submit"
                            isDisabled={!input || opening}
                          >
                            {t({ en: 'Insert', zh: '输入' })}
                          </Button>
                        </form>
                        <div className={styles.browserControls}>
                          {['Tab', 'Enter', 'Backspace', 'Escape', 'ControlOrMeta+a'].map((key) => (
                            <Button
                              variant="ghost"
                              size="sm"
                              key={key}
                              isDisabled={opening}
                              onPress={() => void send({ op: 'key', key })}
                            >
                              {key === 'ControlOrMeta+a'
                                ? t({ en: 'Select all', zh: '全选' })
                                : key}
                            </Button>
                          ))}
                        </div>
                      </Disclosure.Body>
                    </Disclosure.Content>
                  </Disclosure>
                  <Disclosure>
                    <Disclosure.Heading>
                      <Button slot="trigger" variant="ghost" size="sm">
                        {t({ en: 'Browser task', zh: '浏览器任务' })}
                        <Disclosure.Indicator />
                      </Button>
                    </Disclosure.Heading>
                    <Disclosure.Content>
                      <Disclosure.Body className={styles.browserOptions}>
                        <Textarea
                          label={t({ en: 'Task instructions', zh: '任务说明' })}
                          maxLength={2000}
                          rows={2}
                          value={task}
                          onChange={(event) => setTask(event.currentTarget.value)}
                        />
                        <Button
                          isDisabled={!model || !task.trim() || opening}
                          onPress={() => void run()}
                        >
                          {t({ en: 'Let AI operate', zh: '交给 AI 操作' })}
                        </Button>
                        {!model && (
                          <Typography.Paragraph size="sm">
                            {t({ en: 'Select a chat model first.', zh: '请先选择聊天模型。' })}
                          </Typography.Paragraph>
                        )}
                        <Typography.Paragraph size="xs" color="muted">
                          {t({
                            en: 'AI receives your task and visible control labels. Review each click. Keep passwords and payment details out of the remote browser.',
                            zh: 'AI 会收到任务和可见控件的标签，每次点击需你确认。远程浏览器中请勿输入密码或支付信息。',
                          })}
                        </Typography.Paragraph>
                      </Disclosure.Body>
                    </Disclosure.Content>
                  </Disclosure>
                </Popover.Dialog>
              </Popover.Content>
            </Popover>
          </div>
        )}
      </div>
      {invalidAddress && (
        <Alert color="danger">
          {t({ en: 'Enter a valid public HTTPS address.', zh: '请输入有效的公开 HTTPS 网址。' })}
        </Alert>
      )}
      {status && (
        <Alert
          color={failure ? 'danger' : 'info'}
          actions={
            readUrl && (
              <Button size="sm" variant="secondary" onPress={() => read(readUrl)}>
                {t({ en: 'Read page', zh: '阅读网页' })}
              </Button>
            )
          }
        >
          {status}
        </Alert>
      )}
      {!session && !opening && !status && (
        <EmptyState
          size="panel"
          icon={<GlobeIcon size={24} />}
          title={t({ en: 'Open a website', zh: '打开网站' })}
          description={t({
            en: 'Browse public HTTPS sites in a temporary session. Avoid passwords and payment details.',
            zh: '使用临时会话访问公开 HTTPS 网站，请勿输入密码或支付信息。',
          })}
        />
      )}
      {(opening || session) && !frame && (
        <div className={styles.screenPlaceholder}>
          <Spinner label={t({ en: 'Loading the page', zh: '正在加载页面' })} />
        </div>
      )}
      {frame && (
        <>
          <div ref={stage} className={styles.browserStage}>
            <div
              ref={screen}
              style={{
                aspectRatio: viewportWidth / viewportHeight,
                width: 'min(100%, ' + (100 * viewportWidth / viewportHeight) + 'cqh)',
              }}
              className={styles.screen}
              tabIndex={0}
              role="application"
              aria-label={screenLabel}
              aria-busy={opening || undefined}
              onClick={(event) => {
                if (ai || opening) return;
                const rect = event.currentTarget.getBoundingClientRect();
                event.currentTarget.focus({ preventScroll: true });
                if (window.matchMedia('(pointer: fine)').matches)
                  keyboard.current?.focus({ preventScroll: true });
                void send({
                  op: 'pointer',
                  x: Math.max(
                    0,
                    Math.min(
                      viewportWidth - 1,
                      ((event.clientX - rect.left) * viewportWidth) / rect.width,
                    ),
                  ),
                  y: Math.max(
                    0,
                    Math.min(
                      viewportHeight - 1,
                      ((event.clientY - rect.top) * viewportHeight) / rect.height,
                    ),
                  ),
                });
              }}
              onKeyDown={(event) => {
                if (ai || opening || event.nativeEvent.isComposing || composing.current) return;
                const mod = event.ctrlKey || event.metaKey;
                if (mod && event.key.toLowerCase() === 'a') {
                  void send({ op: 'key', key: 'ControlOrMeta+a' });
                } else if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                  void send({ op: event.key === 'ArrowLeft' ? 'back' : 'forward' });
                } else if (mod || event.altKey) return;
                else if (event.key.length === 1) void send({ op: 'type', text: event.key });
                else if ([
                  'Backspace', 'Enter', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
                  'Home', 'End', 'Delete', 'PageUp', 'PageDown',
                ].includes(event.key)) void send({ op: 'key', key: event.key });
                else return;
                event.preventDefault();
                event.stopPropagation();
              }}
              onPaste={(event) => {
                const text = event.clipboardData.getData('text').slice(0, 2000);
                if (!ai && !opening && text) {
                  event.preventDefault();
                  void send({ op: 'type', text });
                }
              }}
            >
              {/* A real input target lets the OS commit composed text once, including CJK. */}
              <textarea
                ref={keyboard}
                className={styles.keyboard}
                tabIndex={-1}
                aria-label={insertLabel}
                autoComplete="off"
                spellCheck={false}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={(event) => {
                  composing.current = false;
                  if (!ai && !opening && event.data)
                    void send({ op: 'type', text: event.data.slice(0, 2000) });
                  event.currentTarget.value = '';
                }}
                onBlur={() => { composing.current = false; }}
              />
              <img
                alt={t({ en: 'Current remote page', zh: '当前远程网页' })}
                draggable={false}
                src={'data:image/jpeg;base64,' + frame.image}
              />
              {target && (
                <span
                  className={styles.cursor}
                  style={{
                    left: (target.x * 100) / viewportWidth + '%',
                    top: (target.y * 100) / viewportHeight + '%',
                  }}
                />
              )}
            </div>
          </div>
          {ai && (
            <Alert
              color="info"
              title={
                step < 0
                  ? t({ en: 'Stopping…', zh: '正在停止…' })
                  : t({ en: 'AI · Step ' + step, zh: 'AI 操作中 · 第 ' + step + ' 步' })
              }
              description={approval?.label ?? target?.label}
              actions={
                <div className={styles.browserControls}>
                  {approval && (
                    <Button
                      size="sm"
                      onPress={() => {
                        setApproval(undefined);
                        approval.accept();
                      }}
                    >
                      {t({ en: 'Confirm action', zh: '确认操作' })}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    isDisabled={step < 0}
                    onPress={() => void take()}
                  >
                    {takeLabel}
                  </Button>
                </div>
              }
            />
          )}
        </>
      )}
    </div>
  );
}
