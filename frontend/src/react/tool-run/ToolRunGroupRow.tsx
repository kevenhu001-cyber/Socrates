import { useId } from 'react';
import { Icon } from '../icons/Icon';
import { categoryIcon } from '../../ui/icons/toolIcons.ts';
import { toolCategory } from '../../render/toolCategory.ts';
import { useLocaleRefresh, WebUiTheme } from '../rn/WebUiTheme';
import { ToolRunRow } from './ToolRunRow';
import { ToolRunDisclosureBody, useToolRunDisclosure } from './ToolRunDisclosure';
import { ToolRunTrigger } from './ToolRunTrigger';
import { toolRunGroupLabel } from '../../chat/toolPresentation/toolPresentationModel';
import type { ToolCallRecord } from './toolRunModel';

interface ToolRunGroupRowProps {
  calls: ReadonlyArray<ToolCallRecord>;
  live: boolean;
}

/**
 * A compact disclosure for a consecutive burst of tool calls.
 *
 * The group owns only the summary row. Each original call remains a normal
 * ToolRunRow underneath it, preserving per-call identity, output and
 * disclosure state. Only completed bursts are grouped; active and failed
 * entries remain independent rows.
 */
export function ToolRunGroupRow({ calls, live }: ToolRunGroupRowProps) {
  useLocaleRefresh();
  const firstCall = calls[0];
  const groupId = `tool-group:${firstCall?.id || 'unknown'}`;
  const disclosure = useToolRunDisclosure(groupId);
  const bodyId = useId();

  const categories = new Set(calls.map((call) => toolCategory(call.name)));
  const category = categories.size === 1 ? [...categories][0] : 'mixed';

  const { text: label, meta = [] } = toolRunGroupLabel([...calls], 'done');

  return (
    <div
      className="tool-run-group"
      data-group-id={firstCall?.id}
      data-state="done"
      data-count={calls.length}
    >
      <WebUiTheme>
        <ToolRunTrigger
          className="tool-run-group-trigger"
          testId={`tool-group-${firstCall?.id || 'unknown'}`}
          label={label}
          bodyId={bodyId}
          open={disclosure.open}
          onToggle={() => disclosure.setOpen(!disclosure.open)}
        >
          {category === 'search' ? (
            <Icon name="search" size={16} className="activity-step-glyph" />
          ) : (
            <span
              className="tool-inline-tool-icon tool-run-group-icon"
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: categoryIcon(category) }}
            />
          )}
          <span className="tool-run-label">{label}</span>
          {meta.length ? <span className="tool-run-state">{meta.join(' · ')}</span> : null}
        </ToolRunTrigger>
      </WebUiTheme>
      <ToolRunDisclosureBody id={bodyId} open={disclosure.open}>
        <div className="tool-run-group-body">
          {calls.map((call) => (
            <ToolRunRow key={call.id} call={call} live={live} />
          ))}
        </div>
      </ToolRunDisclosureBody>
    </div>
  );
}

export default ToolRunGroupRow;
