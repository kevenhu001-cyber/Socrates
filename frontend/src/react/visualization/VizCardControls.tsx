import { Icon } from '../icons/Icon';
import { useState } from 'react';
import { Button } from '../ui/v3/button';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';

export interface VizCardControlsProps {
  cardId: string;
  diagram?: boolean;
  initialView: 'preview' | 'code';
  showSource: boolean;
  viewToggle: boolean;
  onViewChange: (view: 'preview' | 'code') => void;
  onSource: () => void;
  onReload: () => void;
  onExpand: () => void;
}

export function VizCardControls({
  cardId,
  diagram = false,
  initialView,
  showSource,
  viewToggle,
  onViewChange,
  onSource,
  onReload,
  onExpand,
}: VizCardControlsProps) {
  const [view, setView] = useState(initialView);

  function changeView(next: string) {
    if (next !== 'preview' && next !== 'code') return;
    setView(next);
    onViewChange(next);
  }

  return (
    <>
      {viewToggle && (
        <SegmentedControl
          value={view}
          size="xs"
          pill
          aria-label="Card view"
          className="viz-seg"
          onChange={changeView}
        >
          {/* Icon segmented pill — source on the left, preview (▶) on the right. */}
          <SegmentedControl.Option value="code" aria-label="Code">
            <span
              className="viz-seg-btn inline-flex items-center justify-center"
              data-viz-card={cardId}
              data-viz-view-opt="code"
              title="Code"
            >
              <Icon name="terminal" aria-hidden="true" size={14} />
            </span>
          </SegmentedControl.Option>
          <SegmentedControl.Option value="preview" aria-label="Preview">
            <span
              className="viz-seg-btn inline-flex items-center justify-center"
              data-viz-card={cardId}
              data-viz-view-opt="preview"
              title="Preview"
            >
              <Icon name="play" aria-hidden="true" size={14} />
            </span>
          </SegmentedControl.Option>
        </SegmentedControl>
      )}
      <span className="viz-status" role="status">
        <span className="viz-status-dot" />
        <span className="viz-status-label" />
      </span>
      {showSource && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="viz-btn viz-btn-source"
          data-viz-card={cardId}
          title="View source"
          aria-label="View source"
          onClick={onSource}
        >
          <Icon name="fileCode" aria-hidden="true" />
        </Button>
      )}
      {!diagram && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="viz-btn viz-btn-reload"
          data-viz-card={cardId}
          title="Reload"
          aria-label="Reload"
          onClick={onReload}
        >
          <Icon name="refresh" aria-hidden="true" />
        </Button>
      )}
      {!diagram && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="viz-btn viz-btn-expand"
          data-viz-card={cardId}
          title="Expand"
          aria-label="Expand"
          onClick={onExpand}
        >
          <Icon name="expand" aria-hidden="true" />
        </Button>
      )}
    </>
  );
}

export function VizErrorActions({
  onToggleSource,
  onFix,
}: {
  onToggleSource: () => void;
  onFix: () => void;
}) {
  return (
    <div className="viz-error-actions">
      <Button variant="outline" size="xs" className="viz-error-btn" onClick={onToggleSource}>
        Show source
      </Button>
      <Button size="xs" className="viz-error-fix" onClick={onFix}>
        Fix with AI
      </Button>
    </div>
  );
}
