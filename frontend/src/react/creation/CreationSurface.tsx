import { useState, type Ref, type SyntheticEvent } from 'react';
import { Icon } from '../icons/Icon';
import { nativeIslandFrameAttributes } from '../../ui/nativeIslandFrame';
import { Badge } from '../ui/v3/badge';
import { Button } from '../ui/v3/button';
import { Field, FieldGroup, FieldLabel } from '../ui/v3/form';
import { Input } from '../ui/v3/input';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { NativeSelect, NativeSelectOption } from '../ui/v3/native-select';
import { Textarea } from '../ui/v3/textarea';
import { PageViewToggle } from '../ui/page/PageTabs';
import { PageErrorState } from '../ui/page/PageErrorState';
import { PageEmptyState } from '../ui/page/PageEmptyState';
import { PageShell } from '../layout/PageShell';
import { PageHeader } from '../ui/page/PageHeader';
import { PageSearchField } from '../ui/page/PageSearchField';
import { PageToolbar } from '../ui/page/PageToolbar';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { getCurrentLanguage } from '../../i18n/languageState.ts';
import {
  currentCopy,
  imageUrl,
  readImageModel,
  type CreationItem,
  type CreationName,
  type EditorDraft,
  type EditorField,
} from './creationModel.ts';
import { useCreationSurfaceController } from './useCreationSurfaceController.ts';
import type { CreationSurfacePreferences } from './useCreationSurfaceController.ts';

export type { CreationName } from './creationModel.ts';

function CreationHeader({
  name,
  hasItems,
  showHeaderAction,
  query,
  siteView,
  onQueryChange,
  onNew,
  onSiteViewChange,
}: Readonly<{
  name: CreationName;
  hasItems: boolean;
  showHeaderAction: boolean;
  query: string;
  siteView: 'grid' | 'list';
  onQueryChange: (value: string) => void;
  onNew: () => void;
  onSiteViewChange: (value: 'grid' | 'list') => void;
}>) {
  const text = currentCopy();
  const createLabel = name === 'sites' ? text.createSite : text.createAssistant;
  const newAction = showHeaderAction ? (
    <Button
      className={
        name === 'sites' ? 'creation-sites-new ui-page-primary-action' : 'ui-page-primary-action'
      }
      aria-label={createLabel}
      onClick={onNew}
    >
      <Icon name="plus" size={18} />
      <span>{createLabel}</span>
    </Button>
  ) : undefined;
  if (name === 'sites') {
    return (
      <>
        <PageHeader
          titleId="creation-sites-title"
          title={text.sites}
          description={text.sitesDesc}
          actions={newAction}
        />
        {hasItems ? (
          <PageToolbar>
            <PageSearchField
              className="creation-sites-search"
              label={text.searchSites}
              query={query}
              onQuery={onQueryChange}
            />
            <PageViewToggle
              className="creation-sites-view ml-auto"
              value={siteView}
              onChange={onSiteViewChange}
              ariaLabel={text.listView}
              gridLabel={text.gridView}
              listLabel={text.listView}
            />
          </PageToolbar>
        ) : null}
      </>
    );
  }

  return (
    <>
      <PageHeader
        titleId={`creation-${name}-title`}
        title={text[name]}
        description={name === 'images' ? text.imagesDesc : text.assistantsDesc}
        actions={newAction}
      />
      {hasItems ? (
        <PageToolbar>
          <PageSearchField
            className="creation-header-search"
            label={text.search}
            query={query}
            onQuery={onQueryChange}
          />
        </PageToolbar>
      ) : null}
    </>
  );
}

const EMPTY_MESSAGE_KEY: Record<CreationName, 'emptyImages' | 'emptyAssistants' | 'emptySites'> = {
  images: 'emptyImages',
  assistants: 'emptyAssistants',
  sites: 'emptySites',
};

function CreationEmpty({
  name,
  searching,
  onNew,
}: Readonly<{ name: CreationName; searching: boolean; onNew: () => void }>) {
  const text = currentCopy();
  const message = searching ? text.noMatches : text[EMPTY_MESSAGE_KEY[name]];
  /* The image page already has a composer above the list; its empty line is
     a helper under that composer, not a page-level empty heading. */
  if (name === 'images') {
    return (
      <p className="creation-image-hint" role="status">
        {message}
      </p>
    );
  }
  const description = searching
    ? undefined
    : name === 'sites'
      ? text.siteBannerBody
      : text.assistantsDesc;
  const actionLabel = name === 'sites' ? text.createSite : text.createAssistant;
  return (
    <PageEmptyState
      className="creation-empty"
      title={message}
      description={description}
      action={
        searching ? undefined : (
          <Button className={name === 'sites' ? 'creation-sites-new' : undefined} onClick={onNew}>
            {actionLabel}
          </Button>
        )
      }
    />
  );
}

function assistantDescription(item: CreationItem) {
  try {
    return JSON.parse(item.source || '{}').description || '';
  } catch (error) {
    reportSwallow(error, 'creation.assistantDescription.parse');
    return '';
  }
}

function CreationImageGallery({
  items,
  onAction,
  text,
}: Readonly<{
  items: CreationItem[];
  onAction: (action: string, id?: string) => void;
  text: ReturnType<typeof currentCopy>;
}>) {
  return (
    <div className="creation-gallery">
      {items.map((item) => (
        <div className="creation-image-card" key={item.id}>
          <Button
            variant="ghost"
            className="h-auto w-full rounded-none p-0"
            onClick={() => onAction('view-image', item.id)}
            aria-label={item.name || ''}
          >
            <img src={imageUrl(item.id)} loading="lazy" alt={item.name || ''} />
          </Button>
          <div className="creation-image-card-footer">
            <span>{item.name}</span>
            <Button
              variant="secondary"
              size="sm"
              className="creation-image-edit"
              data-action="edit-image"
              onClick={() => onAction('edit-image', item.id)}
            >
              {text.edit}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

function visibilityLabel(item: CreationItem, text: ReturnType<typeof currentCopy>): string {
  if (item.visibility === 'private') return text.private;
  if (item.visibility === 'public') return text.public;
  return text.unlisted;
}

function CreationSitesTable({
  items,
  siteView,
  onAction,
  text,
}: Readonly<{
  items: CreationItem[];
  siteView: 'grid' | 'list';
  onAction: (action: string, id?: string) => void;
  text: ReturnType<typeof currentCopy>;
}>) {
  const locale = getCurrentLanguage() === 'zh' ? 'zh-CN' : 'en-US';
  return (
    <div className={`creation-table creation-sites-table ${siteView === 'grid' ? 'is-grid' : ''}`}>
      <div className="creation-table-head">
        <span>{text.sites}</span>
        <span>{text.sharedWith}</span>
        <span />
      </div>
      {items.map((item) => {
        const date = new Date(item.updatedAt || item.createdAt || Date.now()).toLocaleDateString(
          locale,
          { month: 'short', day: 'numeric' },
        );
        const visibility = visibilityLabel(item, text);
        return (
          <div className="creation-row" key={item.id}>
            <Button
              variant="ghost"
              className="creation-site-main"
              data-action="edit"
              onClick={() => onAction('edit', item.id)}
            >
              <iframe
                className="creation-site-thumb"
                tabIndex={-1}
                {...nativeIslandFrameAttributes({
                  kind: 'creation',
                  html: item.source || '',
                  title: item.title || '',
                })}
                title={item.title || text.sites}
              />
              <span>
                <strong>{item.title}</strong>
                <small>{date}</small>
              </span>
            </Button>
            <Badge variant="outline" className="creation-site-visibility">
              {visibility}
            </Badge>
            <div className="creation-row-actions">
              <Menu modal={false}>
                <Menu.Trigger>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${text.name}: ${item.title || ''}`}
                  >
                    <Icon name="more" size={16} data-icon="inline-start" />
                  </Button>
                </Menu.Trigger>
                <Menu.Content align="end" minWidth={144}>
                  <Menu.Item onSelect={() => onAction('preview', item.id)}>
                    {text.preview}
                  </Menu.Item>
                  <Menu.Item onSelect={() => onAction('edit', item.id)}>{text.edit}</Menu.Item>
                  <Menu.Item
                    className="text-destructive"
                    onSelect={() => onAction('delete', item.id)}
                  >
                    {text.delete}
                  </Menu.Item>
                </Menu.Content>
              </Menu>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CreationStandardTable({
  items,
  onAction,
  text,
}: Readonly<{
  items: CreationItem[];
  onAction: (action: string, id?: string) => void;
  text: ReturnType<typeof currentCopy>;
}>) {
  return (
    <div className="creation-table">
      <div className="creation-table-head">
        <span>{text.name}</span>
        <span />
      </div>
      {items.map((item) => (
        <div className="creation-row" key={item.id}>
          <div>
            <strong>{item.title}</strong>
            <small>{assistantDescription(item)}</small>
          </div>
          <div className="creation-row-actions">
            <Button
              variant="ghost"
              size="sm"
              data-action="use"
              onClick={() => onAction('use', item.id)}
            >
              {text.use}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-action="edit"
              onClick={() => onAction('edit', item.id)}
            >
              {text.edit}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              data-action="delete"
              onClick={() => onAction('delete', item.id)}
              aria-label={text.delete}
            >
              <Icon name="trash" data-icon="inline-start" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

function CreationList({
  name,
  items,
  loading,
  error,
  query,
  siteView,
  onRetry,
  onAction,
}: Readonly<{
  name: CreationName;
  items: CreationItem[];
  loading: boolean;
  error: boolean;
  query: string;
  siteView: 'grid' | 'list';
  onRetry: () => void;
  onAction: (action: string, id?: string) => void;
}>) {
  const text = currentCopy();
  if (loading) return <output className="creation-empty">{text.loading}</output>;
  if (error) {
    return <PageErrorState title={text.error} retryLabel={text.retry} onRetry={onRetry} />;
  }

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleItems = items.filter((item) =>
    (item.title || item.name || '').toLocaleLowerCase().includes(normalizedQuery),
  );
  if (!visibleItems.length)
    return (
      <CreationEmpty
        name={name}
        searching={Boolean(normalizedQuery)}
        onNew={() => onAction('new')}
      />
    );

  if (name === 'images') {
    return <CreationImageGallery items={visibleItems} onAction={onAction} text={text} />;
  }

  if (name === 'sites') {
    return (
      <CreationSitesTable
        items={visibleItems}
        siteView={siteView}
        onAction={onAction}
        text={text}
      />
    );
  }

  return <CreationStandardTable items={visibleItems} onAction={onAction} text={text} />;
}

function ImageComposer({
  prompt,
  model,
  image,
  busy,
  inputRef,
  onPromptChange,
  onModelChange,
  onSubmit,
  onClose,
}: Readonly<{
  prompt: string;
  model: string;
  image: CreationItem | null;
  busy: boolean;
  inputRef: Ref<HTMLTextAreaElement>;
  onPromptChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  onClose: () => void;
}>) {
  const text = currentCopy();
  return (
    <form id="creationImageForm" className="creation-image-form" onSubmit={onSubmit}>
      {image && (
        <div className="creation-image-reference">
          <img src={imageUrl(image.id)} alt={image.name || ''} />
          <span>{image.name}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            onClick={onClose}
            aria-label={text.cancel}
          >
            <Icon name="close" data-icon="inline-start" />
          </Button>
        </div>
      )}
      <Textarea
        variant="plain"
        ref={inputRef}
        name="prompt"
        rows={3}
        placeholder={text.imagePrompt}
        aria-label={text.imagePrompt}
        required
        value={prompt}
        onChange={(event) => onPromptChange(event.currentTarget.value)}
      />
      <div className="creation-image-actions">
        <Input
          name="model"
          placeholder={text.imageModel}
          aria-label={text.imageModel}
          value={model}
          onChange={(event) => onModelChange(event.currentTarget.value)}
        />
        <Button type="submit" disabled={busy}>
          {busy ? text.loading : text.create}
        </Button>
      </div>
    </form>
  );
}

function EditorHeader({
  title,
  cancel,
  onClose,
}: Readonly<{
  title: string;
  cancel: string;
  onClose: () => void;
}>) {
  return (
    <header>
      <h2>{title}</h2>
      <Button variant="ghost" size="icon-sm" type="button" aria-label={cancel} onClick={onClose}>
        <Icon name="close" data-icon="inline-start" />
      </Button>
    </header>
  );
}

function AssistantEditor({
  draft,
  editing,
  busy,
  onDraftChange,
  onClose,
  onSubmit,
}: Readonly<{
  draft: EditorDraft;
  editing: boolean;
  busy: boolean;
  onDraftChange: (field: EditorField, value: string) => void;
  onClose: () => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
}>) {
  const text = currentCopy();
  const titleId = 'creation-assistant-title';
  const descriptionId = 'creation-assistant-description';
  const instructionsId = 'creation-assistant-instructions';
  const starterId = 'creation-assistant-starter';
  return (
    <div className="creation-editor-page">
      <form className="creation-editor" data-editor="assistants" onSubmit={onSubmit}>
        <EditorHeader
          title={editing ? text.edit : text.createAssistant}
          cancel={text.cancel}
          onClose={onClose}
        />
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={titleId}>{text.name}</FieldLabel>
            <Input
              id={titleId}
              name="title"
              maxLength={120}
              required
              value={draft.title}
              onChange={(event) => onDraftChange('title', event.currentTarget.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={descriptionId}>{text.description}</FieldLabel>
            <Input
              id={descriptionId}
              name="description"
              maxLength={240}
              value={draft.description}
              onChange={(event) => onDraftChange('description', event.currentTarget.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={instructionsId}>{text.instructions}</FieldLabel>
            <Textarea
              id={instructionsId}
              name="instructions"
              rows={7}
              required
              value={draft.instructions}
              onChange={(event) => onDraftChange('instructions', event.currentTarget.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={starterId}>{text.starter}</FieldLabel>
            <Input
              id={starterId}
              name="starter"
              maxLength={300}
              value={draft.starter}
              onChange={(event) => onDraftChange('starter', event.currentTarget.value)}
            />
          </Field>
        </FieldGroup>
        <footer>
          <Button variant="ghost" type="button" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? text.loading : text.save}
          </Button>
        </footer>
      </form>
    </div>
  );
}

function SiteEditor({
  draft,
  busy,
  onDraftChange,
  onClose,
  onPreview,
  onSubmit,
}: Readonly<{
  draft: EditorDraft;
  busy: boolean;
  onDraftChange: (field: EditorField, value: string) => void;
  onClose: () => void;
  onPreview: () => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
}>) {
  const text = currentCopy();
  const titleId = 'creation-site-title';
  const sourceId = 'creation-site-source';
  const visibilityId = 'creation-site-visibility';
  return (
    <div className="creation-editor-page">
      <form
        className="creation-editor creation-site-editor"
        data-editor="sites"
        onSubmit={onSubmit}
      >
        <EditorHeader title={text.edit} cancel={text.cancel} onClose={onClose} />
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={titleId}>{text.name}</FieldLabel>
            <Input
              id={titleId}
              name="title"
              maxLength={120}
              required
              value={draft.title}
              onChange={(event) => onDraftChange('title', event.currentTarget.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={sourceId}>{text.code}</FieldLabel>
            <Textarea
              id={sourceId}
              name="source"
              rows={12}
              required
              spellCheck={false}
              value={draft.source}
              onChange={(event) => onDraftChange('source', event.currentTarget.value)}
            />
          </Field>
          <div className="creation-publish-controls">
            <Field>
              <FieldLabel htmlFor={visibilityId}>{text.publish}</FieldLabel>
              <NativeSelect
                id={visibilityId}
                name="visibility"
                value={draft.visibility}
                onChange={(event) => onDraftChange('visibility', event.currentTarget.value)}
              >
                <NativeSelectOption value="private">{text.private}</NativeSelectOption>
                <NativeSelectOption value="unlisted">{text.unlisted}</NativeSelectOption>
                <NativeSelectOption value="public">{text.public}</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Button variant="outline" type="button" data-action="preview-draft" onClick={onPreview}>
              {text.preview}
            </Button>
          </div>
        </FieldGroup>
        <footer>
          <Button variant="ghost" type="button" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? text.loading : text.save}
          </Button>
        </footer>
      </form>
    </div>
  );
}

function CreationSurfaceContent({
  name,
  preferences,
}: Readonly<{
  name: CreationName;
  preferences: CreationSurfacePreferences;
}>) {
  const controller = useCreationSurfaceController(name, preferences);

  if (name === 'assistants' && controller.editor?.type === 'assistants') {
    return (
      <AssistantEditor
        draft={controller.draft}
        editing={Boolean(controller.editor.item)}
        busy={controller.busy}
        onDraftChange={controller.setDraftField}
        onClose={controller.closeEditor}
        onSubmit={controller.submitEditorForm}
      />
    );
  }
  if (name === 'sites' && controller.editor?.type === 'sites') {
    return (
      <SiteEditor
        draft={controller.draft}
        busy={controller.busy}
        onDraftChange={controller.setDraftField}
        onClose={controller.closeEditor}
        onPreview={controller.previewDraft}
        onSubmit={controller.submitEditorForm}
      />
    );
  }

  return (
    <PageShell
      titleId={`creation-${name}-title`}
      hideHeader
      maxWidth="wide"
      className="creation-surface-frame"
    >
      <CreationHeader
        name={name}
        hasItems={controller.items.length > 0}
        showHeaderAction={name !== 'images' && (controller.error || controller.items.length > 0)}
        query={controller.query}
        siteView={controller.siteView}
        onQueryChange={controller.setQuery}
        onNew={() => {
          void controller.handleAction('new');
        }}
        onSiteViewChange={controller.setSiteView}
      />
      {name === 'images' && (
        <ImageComposer
          prompt={controller.imagePrompt}
          model={controller.imageModel}
          image={controller.editor?.type === 'images' ? controller.editor.item : null}
          busy={controller.busy}
          inputRef={controller.imagePromptRef}
          onPromptChange={controller.setImagePrompt}
          onModelChange={controller.setImageModel}
          onSubmit={controller.submitImageForm}
          onClose={controller.closeEditor}
        />
      )}
      <div data-creation-list={name}>
        <CreationList
          name={name}
          items={controller.items}
          loading={controller.loading}
          error={controller.error}
          query={controller.query}
          siteView={controller.siteView}
          onRetry={() => {
            void controller.load();
          }}
          onAction={controller.handleAction}
        />
      </div>
    </PageShell>
  );
}

export function CreationSurfaceView({
  name,
  openRevision,
}: Readonly<{
  name: CreationName;
  openRevision: number;
}>) {
  const [siteView, setSiteView] = useState<'grid' | 'list'>('list');
  const [imagePrompt, setImagePrompt] = useState('');
  const [imageModel, setImageModel] = useState(readImageModel);
  const preferences = {
    siteView,
    setSiteView,
    imagePrompt,
    setImagePrompt,
    imageModel,
    setImageModel,
  };
  return <CreationSurfaceContent key={openRevision} name={name} preferences={preferences} />;
}
