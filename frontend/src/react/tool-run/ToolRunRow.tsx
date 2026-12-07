import { memo, useId } from 'react';
import { toolVerbOf } from '@socrates/ui/turn';
import {
  basename,
  clip,
  filePathOf,
  hostOf,
  queryOf,
  tf,
  translate,
  toolRunLabel,
  urlOf,
} from '../../chat/toolPresentation/toolPresentationModel';
import { ToolRunTrigger } from './ToolRunTrigger';
import { Icon } from '../icons/Icon';
import { isInlineSearchTool, toolCategory } from '../../render/toolCategory';
import { useLocaleRefresh, WebUiTheme } from '../rn/WebUiTheme';
import { isConnectorActivity, ToolActivityIcon, toolActivitySites } from './ToolActivityIcon';
import { ToolRunDetail } from './ToolRunDetail';
import { publicToolDetailOf, type PublicToolDetail } from './publicToolDetail';
import { ToolRunDisclosureBody, useToolRunDisclosure } from './ToolRunDisclosure';
import { toolRunStateOf, type ToolCallRecord, type ToolRunState } from './toolRunModel';

interface ToolRunRowProps {
  call: ToolCallRecord;
  live: boolean;
  /** Mobile live transcript: announce and animate only the newest active call. */
  inlineActive?: boolean;
  /** The most recent active call owns animation; other running calls stay readable. */
  active?: boolean;
  allowSourcePreview?: boolean;
  onSourceReadingChange?: (reading: boolean) => void;
}

/** The same sentence-safe position owns the trigger, its detail and its actions. */
export const ToolRunRow = memo(function ToolRunRow({
  call,
  live,
  inlineActive,
  active,
  allowSourcePreview,
  onSourceReadingChange,
}: ToolRunRowProps) {
  useLocaleRefresh();
  const state = toolRunStateOf(call);
  const detailId = useId();
  const running = live && state === 'running' && (active ?? inlineActive ?? true);
  const inline = inlineActive !== undefined;
  const stateLabel =
    executionStateLabel(state, live) ||
    (live && state === 'running' && !running
      ? translate('tool.status.running', 'Running')
      : undefined);
  const detail = publicToolDetailOf(call);
  const searchLabel = publicSearchLabel(call, state, detail);
  const label =
    searchLabel ||
    (stateLabel && (!live || state !== 'running')
      ? toolActionLabel(call)
      : toolRunLabel(call, state).text);
  const { expandable } = detail;
  const testId = `tool-row-${call.id}`;
  const search = isInlineSearchTool(call.name);
  const sites = toolActivitySites(call, 2, detail.sources);
  const domainPreview =
    inline && call.name !== 'image_search' && search && detail.sources.length > 0;
  const autoPreview = Boolean(domainPreview && allowSourcePreview && state === 'done');
  const disclosure = useToolRunDisclosure(call.id, autoPreview);
  const rowContent = (
    <>
      <span className="tool-run-leading" aria-hidden="true">
        {running ? (
          <Icon
            name="activitySpinner"
            size={16}
            className="activity-step-glyph socrates-step-spinner"
            data-testid="thinking-step-spinner"
          />
        ) : null}
        {sites.length || !running || isConnectorActivity(call.name) ? (
          search && !sites.length ? (
            <Icon name="chromeSearch" size={16} className="activity-step-glyph" />
          ) : (
            <ToolActivityIcon name={call.name} sites={sites} />
          )
        ) : null}
      </span>
      <span
        className="tool-run-label"
        data-testid="thinking-step-title"
        role={inlineActive ? 'status' : undefined}
      >
        {label}
      </span>
      {stateLabel ? (
        <span className="tool-run-state" data-testid="thinking-step-status">
          {stateLabel}
        </span>
      ) : null}
    </>
  );

  return (
    <div
      className={`rn-tool-row${running ? ' is-live' : ''}${inline ? ' inline-live-tool' : ''}`}
      onBlur={
        onSourceReadingChange
          ? (event) => {
              // Moving between a chip and its disclosure does not end inspection.
              if (!event.currentTarget.contains(event.relatedTarget)) onSourceReadingChange(false);
            }
          : undefined
      }
      data-tcid={call.id}
      data-tool={call.name}
      data-state={state}
      data-react-owned="1"
      data-error={state === 'error' ? '1' : undefined}
    >
      <WebUiTheme>
        <ToolRunTrigger
          testId={testId}
          label={label}
          bodyId={detailId}
          open={disclosure.open}
          onToggle={expandable ? () => disclosure.setOpen(!disclosure.open) : undefined}
          inline={inline}
        >
          {rowContent}
        </ToolRunTrigger>
        {expandable ? (
          <ToolRunDisclosureBody id={detailId} open={disclosure.open}>
            <div className="tool-run-detail-body" data-testid="tool-detail">
              <ToolRunDetail
                detail={detail}
                inlineSources={domainPreview}
                onSourceFocus={() => {
                  if (autoPreview) disclosure.setOpen(true);
                  onSourceReadingChange?.(true);
                }}
              />
            </div>
          </ToolRunDisclosureBody>
        ) : null}
      </WebUiTheme>
    </div>
  );
});

export function publicSearchLabel(
  call: ToolCallRecord,
  state: ToolRunState,
  detail: PublicToolDetail,
): string {
  if (call.name === 'image_search' || !isInlineSearchTool(call.name)) return '';
  if (state !== 'done' && state !== 'running') return '';
  const count = detail.siteCount;
  if (!count) return '';
  return state === 'done'
    ? tf('tool.inlineSearchedSites', 'Searched {n} sites', { n: count })
    : tf('tool.inlineSearchingSites', 'Searching {n} sites…', { n: count });
}

function executionStateLabel(state: ToolRunState, live: boolean): string | undefined {
  if (state === 'awaiting') return translate('tool.awaitingApproval', 'Waiting for your decision');
  if (state === 'stopped') return translate('tool.statusStopped', 'Stopped');
  if (state === 'running' && !live) return translate('tool.status.unknown', 'Status unknown');
  return undefined;
}

function toolActionLabel(call: ToolCallRecord): string {
  const verb = toolVerbOf(call.name);
  const category = toolCategory(call.name);
  const target =
    category === 'search'
      ? queryOf(call.input)
      : category === 'fetch'
        ? hostOf(urlOf(call.input))
        : category === 'read' || category === 'write'
          ? basename(filePathOf(call.input))
          : '';
  return [translate(verb.key, verb.fallback), clip(target, 40)].filter(Boolean).join(' · ');
}
