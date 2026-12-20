import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { LoadingIndicator } from '@openai/apps-sdk-ui/components/Indicator';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import { CheckIcon, ReloadIcon } from '../../ui/icons';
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
      pill
      className={styles.segments}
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
      id={id}
      value={value}
      options={options}
      onChange={(option) => onChange(option.value)}
      TriggerView={(option) => (
        <>
          <span className={styles.srOnly}>{label}: </span>
          {option.label}
        </>
      )}
      variant="ghost"
      pill
      block={false}
      dropdownIconType="chevronDown"
      size="md"
      align="end"
      listWidth={152}
      listMinWidth={0}
      listMaxWidth={192}
      optionClassName={styles.preferenceOption}
    />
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
        <LoadingIndicator size={16} aria-hidden="true" />
        {loadingLabel}
      </div>
    );
  if (error)
    return (
      <Alert
        color="danger"
        variant="soft"
        title={t({ en: 'Could not load settings', zh: '设置加载失败' })}
        description={readErrorMessage(
          error,
          t({ en: 'The request failed. Try again.', zh: '请求失败，请重试。' }),
        )}
        actions={
          onRetry && (
            <Button size="sm" color="secondary" variant="soft" onClick={onRetry}>
              <ReloadIcon size={16} />
              {t({ en: 'Retry', zh: '重试' })}
            </Button>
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
          <Button size="sm" color="secondary" variant="soft" onClick={onRetry}>
            {t({ en: 'Retry', zh: '重试' })}
          </Button>
        )}
      </div>
    );
  if (!isPending && !isSuccess) return null;
  const text = isPending ? t({ en: 'Saving…', zh: '正在保存…' }) : savedLabel;
  return (
    <div className={styles.status} role="status" aria-atomic="true">
      {isPending ? <LoadingIndicator size={14} aria-hidden="true" /> : <CheckIcon size={14} />}
      <span className={compact ? styles.srOnly : undefined}>{text}</span>
    </div>
  );
}
