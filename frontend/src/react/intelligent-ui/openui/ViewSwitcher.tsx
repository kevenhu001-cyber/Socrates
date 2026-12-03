import { defineComponent } from '@openuidev/react-lang';
import { useId, useState, type ComponentPropsWithoutRef } from 'react';
import { z } from 'zod/v4';
import { MathText } from '../../rn/useInlineMath';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { children } from './style';

// The SDK forwards DOM attributes, but its public types list only aria-label.
// Override the default radio semantics here: these segments switch tab panels.
const tabListAttributes = {
  role: 'tablist',
  'aria-orientation': 'horizontal',
} satisfies ComponentPropsWithoutRef<'div'>;

function tabAttributes(switcherId: string, index: number, selected: boolean) {
  return {
    role: 'tab',
    id: `${switcherId}-tab-${index}`,
    'aria-checked': undefined,
    'aria-selected': selected,
    'aria-controls': `${switcherId}-panel-${index}`,
  } satisfies ComponentPropsWithoutRef<'button'>;
}

export const ViewSwitcher = defineComponent({
  name: 'ViewSwitcher',
  props: z.object({
    label: z.string(),
    views: z
      .array(z.object({ id: z.string(), label: z.string(), children }))
      .min(2)
      .max(4),
  }),
  description:
    'Switch between 2–4 alternative views of the same subject, such as a chart and its dataset, or two scenarios. Each view needs a distinct stable id and a short label. The first view opens by default. Keep primary controls outside the switcher if they apply to every view.',
  component: function ViewSwitcherView({ props, renderNode }) {
    const distinct = new Map<string, NonNullable<typeof props.views>[number]>();
    for (const view of (props.views ?? []).slice(0, 4)) {
      if (view?.id && view.label && !distinct.has(view.id)) distinct.set(view.id, view);
    }
    const views = Array.from(distinct.values());
    const switcherId = useId();
    const [selection, setSelection] = useState('');
    const [visited, setVisited] = useState(() => new Set<string>());
    const active = distinct.has(selection) ? selection : views[0]?.id;
    if (!active) return null;
    if (views.length === 1) return <>{renderNode(views[0].children)}</>;
    return (
      <div className="iui-view-switcher flex flex-col gap-3">
        <SegmentedControl
          {...tabListAttributes}
          aria-label={props.label}
          className="iui-view-options"
          size="sm"
          pill
          value={active}
          onChange={(value) => {
            if (!distinct.has(value)) return;
            setVisited((previous) => new Set([...previous, active, value]));
            setSelection(value);
          }}
        >
          {views.map((view, index) => (
            <SegmentedControl.Option
              key={view.id}
              value={view.id}
              {...tabAttributes(switcherId, index, view.id === active)}
            >
              <MathText text={view.label} />
            </SegmentedControl.Option>
          ))}
        </SegmentedControl>
        {views.map((view, index) => {
          const isCurrent = view.id === active;
          return (
            <div
              key={view.id}
              id={`${switcherId}-panel-${index}`}
              role="tabpanel"
              aria-labelledby={`${switcherId}-tab-${index}`}
              hidden={!isCurrent}
              tabIndex={isCurrent ? 0 : -1}
            >
              {isCurrent || visited.has(view.id) ? (
                <div className="iui-col iui-flow">{renderNode(view.children)}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  },
});
