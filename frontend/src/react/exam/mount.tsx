import { shellHost } from '../../ui/shellHosts.ts';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { ExamView } from './ExamView';

export function mountExamView(): boolean {
  const host = shellHost('examViewReactRoot');
  if (!host) return false;
  mountOwnedRoot(host, 'exam-view', <ExamView />);
  return true;
}
