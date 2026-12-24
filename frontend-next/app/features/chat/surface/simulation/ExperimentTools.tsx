import { FileButton, Group, Stack, Text } from '@mantine/core';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useState } from 'react';
import { downloadFile } from '../../../../lib/download';
import { useLanguage } from '../../../../lib/language';
import panel from '../../chat.module.css';
import { experimentFile, exportSimulation, type ExperimentFile } from './experimentFile';
import ParameterScan from './ParameterScan';
import type { RawSource, ScanInput, ScanMetric, SimulationFrame, SolverOptions } from './protocol';
import styles from './simulationSettings.module.css';

export default function ExperimentTools({
  source,
  snapshot,
  frame,
  parameters,
  metrics,
  title,
  initialScan,
  defaults,
  onRestore,
  onScan,
}: {
  source: RawSource;
  snapshot: ExperimentFile;
  frame?: SimulationFrame;
  parameters: DemonstrationParameter[];
  metrics: ScanMetric[];
  title: string;
  initialScan?: ScanInput;
  defaults?: SolverOptions;
  onRestore: (experiment: ExperimentFile) => void;
  onScan: (scan: ScanInput) => void;
}) {
  const t = useLanguage();
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [opened, setOpened] = useState(false);
  const read = async (file: File | null) => {
    if (!file) return;
    setStatus('');
    setLoading(true);
    try {
      if (file.size > 200_000) throw new Error();
      const parsed = experimentFile.parse(JSON.parse(await file.text()));
      if (JSON.stringify(parsed.source) !== JSON.stringify(source)) {
        setStatus(
          t({
            en: 'Open the simulation this file was saved from, then restore it there.',
            zh: '请打开保存此文件的仿真，再恢复实验。',
          }),
        );
        return;
      }
      const validValues = (values: Record<string, number>) =>
        Object.entries(values).every(([id, value]) =>
          parameters.some(
            (parameter) => parameter.id === id && value >= parameter.min && value <= parameter.max,
          ),
        );
      if (
        !validValues(parsed.values) ||
        parsed.comparisons.some((entry) => !validValues(entry.values)) ||
        (parsed.scan && !validValues(parsed.scan.values))
      )
        throw new Error();
      onRestore(parsed);
    } catch {
      setStatus(
        t({
          en: 'This file is not a valid Socrates experiment.',
          zh: '此文件不是有效的 Socrates 实验。',
        }),
      );
    } finally {
      setLoading(false);
    }
  };

  const canExport = frame?.views.some((view) => view.kind === 'plot' || view.kind === 'metrics');
  return (
    <details
      className={`${panel.surfaceAccordionItem} ${styles.settings}`}
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>{t({ en: 'Experiment tools', zh: '实验工具' })}</summary>
      <Stack gap="sm" className={panel.surfaceAccordionBody}>
        <Group gap="xs" wrap="wrap">
          <Button
            type="button"
            size="sm"
            variant="outline"
            color="secondary"
            onClick={() =>
              downloadFile(
                new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }),
                `${title}-experiment`,
                'json',
              )
            }
          >
            {t({ en: 'Save experiment', zh: '保存实验' })}
          </Button>
          <FileButton onChange={read} accept=".json,application/json">
            {(props) => (
              <Button
                {...props}
                type="button"
                size="sm"
                variant="outline"
                color="secondary"
                disabled={loading}
              >
                {t({ en: 'Restore experiment', zh: '恢复实验' })}
              </Button>
            )}
          </FileButton>
          {frame && canExport && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              color="secondary"
              onClick={() =>
                exportSimulation(`${title}-results`, frame, {
                  ...snapshot,
                  solver: snapshot.solver ?? defaults,
                  comparisons: snapshot.comparisons.map((entry) => ({
                    ...entry,
                    solver: entry.solver ?? defaults,
                  })),
                })
              }
            >
              {t({ en: 'Export results CSV', zh: '导出结果 CSV' })}
            </Button>
          )}
        </Group>
        {status && (
          <Text size="sm" role="alert">
            {status}
          </Text>
        )}
        {opened && parameters.length > 0 && metrics.length > 0 && (
          <>
            <Text size="sm" fw={500}>
              {t({ en: 'Parameter scan', zh: '参数扫描' })}
            </Text>
            <ParameterScan
              source={source}
              title={title}
              parameters={parameters}
              metrics={metrics}
              input={{ values: snapshot.values, solver: snapshot.solver, time: snapshot.time }}
              initial={initialScan}
              onSnapshot={onScan}
            />
          </>
        )}
      </Stack>
    </details>
  );
}
