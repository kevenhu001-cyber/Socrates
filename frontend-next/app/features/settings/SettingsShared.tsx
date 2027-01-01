import { Button as HeroButton } from '@heroui/react/button';

import { Alert } from '../../ui/Alert';

import { SegmentedControl } from '../../ui/ChoiceControls';

import { Select } from '@heroui/react/select';
import { ListBox } from '@heroui/react/list-box';
import type { CSSProperties, ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import { CheckIcon, ReloadIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import { readErrorMessage } from './settings.utils';
import styles from './settings.module.css';

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.section} data-setting={title} tabIndex={-1}>
      <header className={styles.sectionHeader}>
        <div className={styles.sectionIntro}>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function PreferenceRow({
  title,
  description,
  htmlFor,
  feedback,
  children,
}: {
  title: string;
  description?: string;
  htmlFor?: string;
  feedback?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.preference} data-setting={title} tabIndex={-1}>
      <div className={styles.preferenceCopy}>
        <div className={styles.preferenceTitle}>
          {htmlFor ? <label htmlFor={htmlFor}>{title}</label> : <span>{title}</span>}
          {feedback}
        </div>
        {description && <p>{description}</p>}
      </div>
      <div className={styles.preferenceControl}>{children}</div>
    </div>
  );
}

type Choice<T extends string> = { value: T; label: string };

// The choice value is stored, never the translated label.
export function PreferenceSegments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <SegmentedControl
      aria-label={label}
      value={value}
      onChange={onChange}
      size="md"
      className={styles.segments}
      data-motion-track
      style={{
        '--segment-count': options.length,
        '--segment-index': Math.max(0, options.findIndex((option) => option.value === value)),
      } as CSSProperties}
    >
      {options.map((option) => (
        <SegmentedControl.Option key={option.value} value={option.value}>
          {option.label}
        </SegmentedControl.Option>
      ))}
    </SegmentedControl>
  );
}

export function PreferenceSelect<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <Select
      aria-label={label}
      variant="secondary"
      className={styles.selectQuiet}
      value={value}
      onChange={(key) => {
        const choice = options.find((option) => option.value === key);
        if (choice) onChange(choice.value);
      }}
    >
      <Select.Trigger id={id}>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover placement="bottom end">
        <ListBox>
          {options.map((option) => (
            <ListBox.Item key={option.value} id={option.value} textValue={option.label}>
              {option.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

export function QueryBoundary({
  loading,
  error,
  onRetry,
  children,
  loadingLabel,
}: {
  loading: boolean;
  error: unknown;
  onRetry?: () => void;
  children: ReactNode;
  loadingLabel: string;
}) {
  const t = useLanguage();
  if (loading)
    return (
      <div className={styles.status} role="status">
        <Spinner size={16} delayed={false} />
        {loadingLabel}
      </div>
    );
  if (error)
    return (
      <Alert
        color="danger"
        title={t({ en: 'Could not load settings', zh: '设置加载失败' })}
        description={readErrorMessage(
          error,
          t({ en: 'The request failed. Try again.', zh: '请求失败，请重试。' }),
        )}
        actions={
          onRetry && (
            <HeroButton variant="secondary" size="sm" onPress={onRetry}>
              <ReloadIcon size={16} />
              {t({ en: 'Retry', zh: '重试' })}
            </HeroButton>
          )
        }
      />
    );
  return <>{children}</>;
}

export function MutationStatus({
  isPending,
  isError,
  isSuccess,
  error,
  savedLabel,
  onRetry,
  compact,
}: {
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  savedLabel: string;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const t = useLanguage();
  if (isError)
    return (
      <div className={styles.status} data-error role="alert">
        {readErrorMessage(error, t({ en: 'Could not save. Try again.', zh: '未能保存，请重试。' }))}
        {onRetry && (
          <HeroButton variant="secondary" size="sm" onPress={onRetry}>
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        )}
      </div>
    );
  if (!isPending && !isSuccess) return null;
  const text = isPending ? t({ en: 'Saving…', zh: '正在保存…' }) : savedLabel;
  return (
    <div className={styles.status} role="status" aria-atomic="true">
      {isPending ? <Spinner size={14} delayed={false} /> : <CheckIcon size={14} />}
      <span className={compact ? styles.srOnly : undefined}>{text}</span>
    </div>
  );
}
