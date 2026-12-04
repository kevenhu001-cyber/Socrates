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
  urlOf,
} from '../../chat/toolPresentation/toolPresentationModel';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { isInlineSearchTool, toolCategory } from '../../render/toolCategory';
import { useLocaleRefresh, WebUiTheme } from '../rn/WebUiTheme';
import { ToolActivityIcon, toolActivitySites } from './ToolActivityIcon';
import { ToolRunDetail } from './ToolRunDetail';
import { publicToolDetailOf, type PublicToolDetail } from './publicToolDetail';
import { useToolRunDisclosure } from './ToolRunDisclosure';
import { toolRunView, type ToolCallRecord, type ToolRunView } from './toolRunModel';

interface ToolRunRowProps {
  call: ToolCallRecord;
  live: boolean;
  /** Mobile live transcript: announce and animate only the newest active call. */
  inlineActive?: boolean;
}

/** The same sentence-safe position owns the trigger, its detail and its actions. */
export const ToolRunRow = memo(function ToolRunRow({ call, live, inlineActive }: ToolRunRowProps) {
  useLocaleRefresh();
  const view = toolRunView(call);
  const disclosure = useToolRunDisclosure(view.id);
  const detailId = useId();
  const running = live && view.state === 'running' && inlineActive !== false;
  const inline = inlineActive !== undefined;
  const stateLabel = executionStateLabel(view.state, live);
  const detail = publicToolDetailOf(view, call);
  const searchLabel = inline ? inlineSearchLabel(call, view.state, detail) : '';
  const label = searchLabel || (stateLabel ? toolActionLabel(call) : view.label);
  const { expandable } = detail;
  const testId = `tool-row-${view.id}`;
  const search = isInlineSearchTool(call.name);
  const sites = toolActivitySites(call);
  const rowContent = (
    <>
      {running && search ? (
        <Icon
          name="activitySpinner"
          size={16}
          className="activity-step-glyph socrates-step-spinner"
          data-testid="thinking-step-spinner"
        />
      ) : search && (!inline || !sites.length) ? (
        <Icon name="search" size={16} className="activity-step-glyph" />
      ) : (
        <ToolActivityIcon name={view.name} sites={sites} />
      )}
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
      {running && !search ? (
        <Icon
          name="activitySpinner"
          size={16}
          className="activity-step-glyph socrates-step-spinner"
          data-testid="thinking-step-spinner"
        />
      ) : null}
      {expandable ? (
        <Icon
          name={
            inline
              ? disclosure.open ? 'chevronDown' : 'chevronRight'
              : disclosure.open ? 'chevronUp' : 'chevronDown'
          }
          size={inline ? 14 : 16}
          className={inline ? 'inline-tool-chevron' : undefined}
        />
      ) : null}
    </>
  );

  return (
    <div
      className={`rn-tool-row${running ? ' is-live' : ''}${inline ? ' inline-live-tool' : ''}`}
      data-tcid={view.id}
      data-tool={view.name}
      data-state={view.state}
      data-react-owned="1"
      data-error={view.state === 'error' ? '1' : undefined}
    >
      <WebUiTheme>
        {expandable ? (
          <Button
            variant="surface"
            type="button"
            className="tool-run-trigger"
            data-testid={testId}
            title={label}
            aria-expanded={disclosure.open}
            aria-controls={detailId}
            onClick={() => disclosure.setOpen(!disclosure.open)}
          >
            {rowContent}
          </Button>
        ) : (
          <div className="tool-run-trigger" data-testid={testId} title={label}>
            {rowContent}
          </div>
        )}
        {disclosure.open && expandable ? (
          <div id={detailId} className="tool-run-detail-body" data-testid="tool-detail">
            <ToolRunDetail detail={detail} exactHosts={inline} />
          </div>
        ) : null}
      </WebUiTheme>
    </div>
  );
});

function inlineSearchLabel(
  call: ToolCallRecord,
  state: ToolRunView['state'],
  detail: PublicToolDetail,
): string {
  if (call.name === 'image_search' || !isInlineSearchTool(call.name)) return '';
  if (state !== 'done' && state !== 'running') return '';
  const sites = new Set(
    detail.sections.flatMap((section) =>
      section.kind === 'sources'
        ? section.items.map((source) => hostOf(source.url)).filter(Boolean)
        : [],
    ),
  );
  if (!sites.size) return '';
  return state === 'done'
    ? tf('tool.inlineSearchedSites', 'Searched {n} sites', { n: sites.size })
    : tf('tool.inlineSearchingSites', 'Searching {n} sites…', { n: sites.size });
}

function executionStateLabel(state: ToolRunView['state'], live: boolean): string | undefined {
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
