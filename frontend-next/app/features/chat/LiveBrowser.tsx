import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { Textarea, TextInput } from '../../ui/Fields';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { IconButton } from '../../ui/IconButton';
import { ChevronLeftIcon, ChevronRightIcon, ReloadIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import { useModels } from './models';
import { browserCommand, runBrowserTask, watchBrowser, type Frame } from './browserAgent';
import styles from './workbench.module.css';

interface Session {
  id: string;
  revision: number;
}
interface Approval {
  label: string;
  accept: () => void;
}

export default function LiveBrowser({
  initialUrl,
  exit,
}: {
  initialUrl: string;
  exit: () => void;
}) {
  const t = useLanguage();
  const { model } = useModels();
  const [address, setAddress] = useState(initialUrl);
  const [session, setSession] = useState<Session>();
  const current = useRef<Session | undefined>(undefined);
  const [frame, setFrame] = useState<Frame>();
  const [opening, setOpening] = useState(false);
  const [input, setInput] = useState('');
  const [task, setTask] = useState('');
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState('');
  const [approval, setApproval] = useState<Approval>();
  const [target, setTarget] = useState<{ x: number; y: number; label: string }>();
  const agent = useRef<AbortController | undefined>(undefined);
  const alive = useRef(true);
  const manual = useRef(Promise.resolve());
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
      setStatus(disconnected);
      void browserCommand({ op: 'close', id }).catch(() => undefined);
    }
    void watchBrowser(id, controller.signal, setFrame).then(end, end);
    return () => controller.abort();
  }, [session, disconnected]);

  async function open() {
    const url = /^https?:\/\//i.test(address.trim()) ? address.trim() : 'https://' + address.trim();
    if (session) return send({ op: 'navigate', url });
    setOpening(true);
    setStatus('');
    try {
      const result = await browserCommand<Session>({ op: 'start', url });
      if (!alive.current)
        return void browserCommand({ op: 'close', id: result.id }).catch(() => undefined);
      current.current = result;
      setSession(result);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      setStatus(
        code === 'BROWSER_OFFLINE'
          ? t({
              en: 'The Chromium worker is not configured.',
              zh: '服务端尚未配置 Chromium 浏览器节点。',
            })
          : code === 'SESSION_LIMIT'
            ? t({
                en: 'Close the other browser session first.',
                zh: '会话已达上限，请先关闭其他浏览器会话。',
              })
            : t({
                en: 'Cannot open the page. Check the HTTPS address and worker.',
                zh: '无法打开网页，请检查 HTTPS 地址及浏览器节点。',
              }),
      );
    } finally {
      setOpening(false);
    }
  }

  function send(command: object) {
    if (!session || agent.current || ai) return;
    setStatus('');
    manual.current = manual.current
      .then(async () => {
        if (current.current?.id !== session.id) return;
        await browserCommand({ id: session.id, ...command });
      })
      .catch(() => setStatus(failed));
  }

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
        setStatus(message || t({ en: 'You have control.', zh: '已切换至手动操作。' }));
      }
    } catch {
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
    if (!model || !session || !task.trim() || agent.current) return;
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
  return (
    <div
      className={['flex flex-col', styles.live].filter(Boolean).join(' ')}
      style={{ gap: '0.75rem' }}
    >
      <div
        className="flex items-center flex-wrap gap-4"
        style={{ justifyContent: 'space-between' }}
      >
        <HeroButton variant="ghost" size="sm" onPress={exit}>
          {t({ en: 'Exit browser', zh: '退出浏览器' })}
        </HeroButton>
        <Typography.Paragraph size="sm" role="status">
          {ai
            ? step < 0
              ? t({ en: 'Stopping…', zh: '正在停止…' })
              : t({ en: 'AI · Step ' + step, zh: 'AI 操作中 · 第 ' + step + ' 步' })
            : t({ en: 'Manual control', zh: '手动操作' })}
        </Typography.Paragraph>
        {ai && (
          <HeroButton variant="danger" size="sm" isDisabled={step < 0} onPress={() => void take()}>
            {takeLabel}
          </HeroButton>
        )}
      </div>
      <form
        className={styles.bar}
        onSubmit={(event) => {
          event.preventDefault();
          if (!ai && !opening) void open();
        }}
      >
        {session && (
          <IconButton
            compact
            type="button"
            disabled={ai}
            aria-label={t({ en: 'Back', zh: '后退' })}
            onClick={() => send({ op: 'back' })}
          >
            <ChevronLeftIcon />
          </IconButton>
        )}
        {session && (
          <IconButton
            compact
            type="button"
            disabled={ai}
            aria-label={t({ en: 'Forward', zh: '前进' })}
            onClick={() => send({ op: 'forward' })}
          >
            <ChevronRightIcon />
          </IconButton>
        )}
        {session && (
          <IconButton
            compact
            type="button"
            disabled={ai}
            aria-label={t({ en: 'Reload', zh: '刷新' })}
            onClick={() => send({ op: 'reload' })}
          >
            <ReloadIcon />
          </IconButton>
        )}
        <TextInput
          flex={1}
          miw={0}
          aria-label={addressLabel}
          placeholder={addressLabel}
          disabled={ai || opening}
          value={address}
          onChange={(e) => setAddress(e.currentTarget.value)}
        />
        <HeroButton size="sm" type="submit" isDisabled={ai || !address.trim()} isPending={opening}>
          {opening ? <HeroSpinner size="sm" color="current" /> : null}
          {t({ en: 'Go', zh: '打开' })}
        </HeroButton>
      </form>
      {status && (
        <Typography.Paragraph size="sm" role="status">
          {status}
        </Typography.Paragraph>
      )}
      {session && !frame && <Spinner label={t({ en: 'Loading the page', zh: '正在加载页面' })} />}
      {frame && (
        <>
          <Typography.Paragraph size="xs" color="muted" truncate title={frame.url}>
            {frame.url}
          </Typography.Paragraph>
          <div
            className={styles.screen}
            tabIndex={0}
            role="application"
            aria-label={t({ en: 'Live browser', zh: '实时浏览器' })}
            onClick={(event) => {
              if (ai) return void take();
              const rect = event.currentTarget.getBoundingClientRect();
              send({
                op: 'pointer',
                x: ((event.clientX - rect.left) * 960) / rect.width,
                y: ((event.clientY - rect.top) * 640) / rect.height,
              });
            }}
            onKeyDown={(event) => {
              if (
                ai ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                event.key === 'Tab' ||
                event.nativeEvent.isComposing
              )
                return;
              if (event.key.length === 1) send({ op: 'type', text: event.key });
              else if (['Backspace', 'Enter', 'Escape', 'ArrowUp', 'ArrowDown'].includes(event.key))
                send({ op: 'key', key: event.key });
              else return;
              event.preventDefault();
            }}
          >
            <img alt="" draggable={false} src={'data:image/jpeg;base64,' + frame.image} />
            {target && (
              <span
                className={styles.cursor}
                style={{ left: target.x / 9.6 + '%', top: target.y / 6.4 + '%' }}
              />
            )}
          </div>
          {target && <Typography.Paragraph size="sm">{target.label}</Typography.Paragraph>}
          {approval && (
            <HeroButton
              onPress={() => {
                setApproval(undefined);
                approval.accept();
              }}
            >
              {t({ en: 'Confirm action', zh: '确认操作' })} {approval.label.slice(0, 24)}
            </HeroButton>
          )}
          {!ai && (
            <>
              <form
                className={styles.bar}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (input) {
                    send({ op: 'type', text: input });
                    setInput('');
                  }
                }}
              >
                <TextInput
                  flex={1}
                  miw={0}
                  autoComplete="off"
                  value={input}
                  maxLength={2000}
                  placeholder={t({
                    en: 'Click a field, then type here',
                    zh: '先点网页输入框，再在此输入',
                  })}
                  onChange={(e) => setInput(e.currentTarget.value)}
                />
                <HeroButton variant="secondary" size="sm" type="submit">
                  {t({ en: 'Insert', zh: '输入' })}
                </HeroButton>
              </form>
              <div className="flex items-center flex-wrap" style={{ gap: 4 }}>
                {['Tab', 'Enter', 'Backspace', 'Escape', 'ControlOrMeta+a'].map((key) => (
                  <HeroButton
                    variant="ghost"
                    size="sm"
                    key={key}
                    onPress={() => send({ op: 'key', key })}
                  >
                    {key === 'ControlOrMeta+a' ? t({ en: 'Select all', zh: '全选' }) : key}
                  </HeroButton>
                ))}
                {[-440, 440].map((delta) => (
                  <HeroButton
                    variant="secondary"
                    size="sm"
                    key={delta}
                    onPress={() => send({ op: 'scroll', delta })}
                  >
                    {delta > 0 ? '↓' : '↑'}
                  </HeroButton>
                ))}
              </div>
              <Textarea
                label={t({ en: 'Browser task', zh: '浏览器任务' })}
                maxLength={2000}
                value={task}
                placeholder={t({
                  en: 'Fill in the name Alex and city London',
                  zh: '在姓名栏填入张三，城市填入上海',
                })}
                onChange={(e) => setTask(e.currentTarget.value)}
              />
              <HeroButton isDisabled={!model || !task.trim()} onPress={() => void run()}>
                {t({ en: 'Let AI operate', zh: '交给 AI 操作' })}
              </HeroButton>
              {!model && (
                <Typography.Paragraph size="sm">
                  {t({ en: 'Select a chat model first.', zh: '请先选择聊天模型。' })}
                </Typography.Paragraph>
              )}
            </>
          )}
        </>
      )}
      <Typography.Paragraph size="xs" color="muted">
        {t({
          en: 'Temporary remote browser. AI receives your task and visible control labels and options. Review each click. Do not enter secrets or payment details.',
          zh: '临时远程浏览器。AI 会收到任务及可见控件的标签和选项，每次点击需你确认。请勿输入密码、验证码或支付信息。',
        })}
      </Typography.Paragraph>
    </div>
  );
}
