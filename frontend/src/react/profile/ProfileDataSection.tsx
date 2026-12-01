import { Button as UiButton } from '../ui/v3/button';
import { SectionCard } from '../ui/page/SectionCard';
import type { ProfileDispatch } from './types';
import { profileText } from './profileText';

function ProfileActionRow({
  title,
  description,
  actionLabel,
  onAction,
  warning = false,
}: Readonly<{
  title: string;
  description: string;
  actionLabel: string;
  onAction: () => void;
  warning?: boolean;
}>) {
  return (
    <div className="profile-action-row">
      <div>
        <div className="profile-action-label">{title}</div>
        <div className="profile-action-desc">{description}</div>
      </div>
      <UiButton type="button" variant={warning ? 'destructive' : 'outline'} onClick={onAction}>
        {actionLabel}
      </UiButton>
    </div>
  );
}

export function ProfileDataSection({ dispatch }: Readonly<{ dispatch: ProfileDispatch }>) {
  return (
    <SectionCard
      className="profile-section"
      title={profileText('profile.data', 'Data')}
      description={profileText(
        'profile.dataDesc',
        'Usage, archived chats, and the local data you can clear.',
      )}
    >
      <ProfileActionRow
        title={profileText('profile.usage', 'Token usage')}
        description={profileText(
          'profile.usage.desc',
          'View daily token usage heatmap and monthly breakdown.',
        )}
        actionLabel={profileText('profile.view', 'View')}
        onAction={dispatch.openUsage}
      />
      <ProfileActionRow
        title={profileText('profile.archivedSessions', 'Archived sessions')}
        description={profileText(
          'profile.archivedSessionsDesc',
          'Archived chats stay here for 30 days. Archive from a Recents row, then Restore or Delete forever.',
        )}
        actionLabel={profileText('profile.manage', 'Manage')}
        onAction={dispatch.openStorage}
      />
      <ProfileActionRow
        title={profileText('profile.promptTemplates', 'Prompt templates')}
        description={profileText(
          'profile.promptTemplatesDesc',
          'Reusable prompts you can fire from the chat with /shortcut.',
        )}
        actionLabel={profileText('profile.manage', 'Manage')}
        onAction={dispatch.openPromptTemplates}
      />
      <ProfileActionRow
        title={profileText('profile.clearConversations', 'Clear conversations')}
        description={profileText(
          'profile.clearConversationsDesc',
          'Remove all local chat history.',
        )}
        actionLabel={profileText('profile.clear', 'Clear')}
        onAction={dispatch.clearCache}
        warning
      />
      <ProfileActionRow
        title={profileText('profile.clearApiSettings', 'Clear API settings')}
        description={profileText(
          'profile.clearApiSettingsDesc',
          'Remove all configured API providers and keys.',
        )}
        actionLabel={profileText('profile.clear', 'Clear')}
        onAction={dispatch.clearSettings}
        warning
      />
    </SectionCard>
  );
}
