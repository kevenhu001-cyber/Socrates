import { CircleDashed } from '@openai/apps-sdk-ui/components/Icon';

/** The SDK's loading component renders a div. Its dashed circle is safe in
 * phrasing content too, including the tool disclosure's native button. */
export function ActivitySpinner({ testId }: { testId?: string }) {
  return (
    <CircleDashed
      width={16}
      height={16}
      className="activity-step-glyph socrates-step-spinner"
      aria-hidden="true"
      focusable="false"
      data-testid={testId}
    />
  );
}
