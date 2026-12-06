import { useEffect, useState } from 'react';
import { SourceAvatar } from '../sources/SourceAvatar';
import { faviconUrlOf } from '@socrates/core/toolCardModel';
import { isInlineSearchTool, toolCategory } from '../../render/toolCategory';
import { toolIcon } from '../../ui/icons/toolIcons.ts';
import { connectorActivityOf, connectorToolIdOf } from '../../chat/toolPresentation/toolActivity';
import { hostOf, urlOf } from '../../chat/toolPresentation/toolPresentationModel';
import { publicSourceSites } from './toolRunDetails';
import type { SourceItem, ToolCallRecord } from './toolRunModel';

// Reuse local vendor marks, loaded only for connector activity.
const marks = new Map<string, string>();
let catalog: Promise<typeof import('../../connector-icons')> | undefined;

export function isConnectorActivity(name: string): boolean {
  return name.startsWith('oc_') || Boolean(connectorActivityOf(name, undefined));
}

export function toolActivitySites(
  call?: ToolCallRecord,
  limit = 2,
  sources?: readonly SourceItem[],
): string[] {
  if (!call) return [];
  if (toolCategory(call.name) === 'fetch') {
    const url = urlOf(call.input);
    return faviconUrlOf(url) ? [url] : [];
  }
  if (!isInlineSearchTool(call.name)) return [];
  return (sources ?? publicSourceSites(call.results))
    .filter((source) => faviconUrlOf(source.url))
    .slice(0, limit)
    .map((source) => source.url);
}

export function ToolSiteMarks({ sites }: { sites: readonly string[] }) {
  return (
    <span className="tool-site-marks" aria-hidden="true">
      {sites.map((url) => (
        <SourceAvatar
          key={faviconUrlOf(url)}
          url={url}
          host={hostOf(url)}
          className="tool-site-mark"
          testId="tool-site-mark"
        />
      ))}
    </span>
  );
}

export function ToolActivityIcon({ name, sites = [] }: { name: string; sites?: string[] }) {
  const [resolved, setResolved] = useState({ name, markup: marks.get(name) || '' });
  useEffect(() => {
    if (marks.has(name) || !isConnectorActivity(name)) return;
    let current = true;
    catalog ??= import('../../connector-icons');
    void catalog
      .then((icons) => {
        const id = connectorToolIdOf(name, icons.connectorIconIds());
        const markup = icons.getConnectorActivityIconMarkup(id);
        marks.set(name, markup);
        if (current) setResolved({ name, markup });
      })
      .catch(() => {
        // Keep the category icon if the optional vendor chunk cannot load.
        catalog = undefined;
      });
    return () => {
      current = false;
    };
  }, [name]);

  if (sites.length) {
    return <ToolSiteMarks sites={sites} />;
  }
  const brand = marks.get(name) || (resolved.name === name ? resolved.markup : '');
  return (
    <span
      className={`tool-inline-tool-icon${brand ? ' is-connector-brand' : ''}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: brand || toolIcon(name) }}
    />
  );
}
