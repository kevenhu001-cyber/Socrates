import { getProviderPreset } from '@socrates/contracts';
import type { Ref } from 'react';
import { i18n } from '../../ui/legacyI18n.ts';
import { ProviderMark } from '../providers/ProviderMark';
import { GroupRow } from '../ui/page/GroupRow';
import type { SettingsProviderErrors, SettingsProviderSnapshot } from './types';
import type { SettingsLabel } from './settings.types';

export function ProviderList({
  listRef,
  providers,
  errors,
  label,
  onOpen,
}: Readonly<{
  listRef: Ref<HTMLDivElement>;
  providers: SettingsProviderSnapshot[];
  errors: SettingsProviderErrors;
  label: SettingsLabel;
  onOpen: (id: string) => void;
}>) {
  if (!providers.length) {
    return (
      <p className="provider-empty">
        {i18n('settings.noCustomProviders', 'No personal providers yet.')}
      </p>
    );
  }

  return (
    <div ref={listRef}>
      {providers.map((provider) => {
        const vendor = getProviderPreset(provider.providerId)?.label;
        const name =
          provider.label || vendor || provider.model || label('模型服务商', 'Model provider');
        const status = Object.keys(errors[provider.id] ?? {}).length
          ? { label: label('需要修正', 'Needs attention'), kind: 'error' }
          : provider.isActive
            ? { label: label('使用中', 'In use'), kind: 'active' }
            : !vendor || !provider.hasKey
              ? {
                  label: vendor
                    ? label('待配置', 'Not configured')
                    : label('已停用', 'Unsupported'),
                  kind: 'muted',
                }
              : null;
        return (
          <GroupRow
            key={provider.id}
            className="provider-card"
            data-provider-id={provider.id}
            leading={<ProviderMark providerId={provider.providerId} size={20} />}
            title={name}
            description={[
              vendor !== name ? vendor : null,
              provider.model !== name ? provider.model : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            value={
              status && (
                <span className="provider-card-status" data-state={status.kind}>
                  {status.label}
                </span>
              )
            }
            onClick={() => onOpen(provider.id)}
          />
        );
      })}
    </div>
  );
}
