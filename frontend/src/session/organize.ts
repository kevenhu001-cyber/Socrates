/* Opens the session tag editor and applies session organization changes. */
import { createElement } from 'react';
import { dispatchSession, sessionStore } from '../store/index.ts';
import { serverCache } from './serverCache.ts';
import { findServerSessionIndex, getKnownTags, flushRecentsReconcile } from './recents.ts';
import { getCachedProjects } from '../projects/projectCache.ts';
import { apiFetch } from '../util/api/index.ts';
import { showToast } from '../ui/toast.js';
import { mountOwnedRoot } from '../react/lib/boot/ownedRoot';
import { TagEditorPopover } from '../react/session-tags/TagEditorPopover';
import { reportSwallow } from '../util/reportSwallow';
import { t } from '../i18n/index.ts';
import { renderRecents } from './recentsView';

/** The subset of an event the tag popover consumes. */
interface TagEditorEvent {
  stopPropagation(): void;
  preventDefault(): void;
  currentTarget?: Element | null;
}

function _t(key: string, fallback?: string): string {
  try {
    if (typeof window !== 'undefined' && typeof window.t === 'function') {
      const v = window.t(key);
      if (v && v !== key) return v;
    }
    const val = t(key);
    if (val && val !== key) return val;
  } catch {
    /* empty-catch: intentional — translation is best-effort */
  }
  return fallback != null ? fallback : key;
}
function _renderRecents(): void {
  try {
    renderRecents();
  } catch {
    /* empty-catch: intentional — rendering is best-effort */
  }
}

interface OpenEditor {
  host: HTMLElement;
  restoreFocus: HTMLElement | null;
  saving: boolean;
  dispose: () => void;
}

let editor: OpenEditor | null = null;

function closeEditor({ restoreFocus }: { restoreFocus: boolean }): void {
  const active = editor;
  if (!active || active.saving) return;
  editor = null;
  const focusWasInside =
    active.host.contains(document.activeElement) || document.activeElement === document.body;
  active.dispose();
  if (restoreFocus && focusWasInside && active.restoreFocus?.isConnected) {
    active.restoreFocus.focus({ preventScroll: true });
  }
}

export function closeTagEditor(): void {
  closeEditor({ restoreFocus: true });
}

function tagViewport() {
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const right = left + (viewport?.width ?? window.innerWidth);
  const bottom = top + (viewport?.height ?? window.innerHeight);
  return { left, top, right, bottom };
}

function positionTagPopover(pop: HTMLElement, row: HTMLElement | null): void {
  const { left, top, right, bottom } = tagViewport();
  pop.style.maxWidth = `${right - left - 16}px`;
  const width = pop.offsetWidth;
  const rect = row?.isConnected ? row.getBoundingClientRect() : null;
  const x = rect ? rect.right - width : (left + right - width) / 2;
  pop.style.left = `${Math.max(left + 8, Math.min(x, right - width - 8))}px`;
  if (!rect) {
    pop.style.top = `${top + (bottom - top) / 5}px`;
    pop.style.bottom = '';
    pop.style.maxHeight = `${((bottom - top) * 4) / 5 - 8}px`;
    return;
  }

  const below = bottom - Math.max(top + 8, rect.bottom + 6) - 8;
  const above = Math.min(bottom - 8, rect.top - 6) - top - 8;
  const flip = below < 160 && above > below;
  pop.style.top = flip ? '' : `${Math.max(top + 8, rect.bottom + 6)}px`;
  pop.style.bottom = flip ? `${window.innerHeight - Math.min(bottom - 8, rect.top - 6)}px` : '';
  pop.style.maxHeight = `${Math.max(0, flip ? above : below)}px`;
}

export function openTagEditor(id: string, event?: TagEditorEvent | null): void {
  event?.stopPropagation();
  event?.preventDefault();
  const idx = findServerSessionIndex(id);
  if (idx < 0 || editor?.saving) return;
  closeEditor({ restoreFocus: false });

  const session = serverCache.sessions[idx];
  const tags = Array.isArray(session.tags) ? session.tags.slice() : [];
  const row =
    event?.currentTarget?.closest<HTMLElement>('.recent-item') ??
    document.querySelector<HTMLElement>(
      '.recent-item[data-recent-actual="' + CSS.escape(id) + '"]',
    );
  const pop = document.createElement('div');
  pop.id = 'tagEditorPopover';
  pop.className = 'tag-editor-popover';
  document.body.appendChild(pop);

  const position = () => positionTagPopover(pop, row);
  position();
  const viewport = window.visualViewport;
  const dismiss = (event: MouseEvent) => {
    if (event.target instanceof Node && !pop.contains(event.target)) {
      closeEditor({ restoreFocus: false });
    }
  };
  const root = mountOwnedRoot(
    pop,
    'session-tag-editor',
    createElement(TagEditorPopover, {
      tags,
      knownTags: getKnownTags(),
      labels: {
        title: _t('tag.title', 'Tags for this session'),
        field: _t('tag.field', 'Tags'),
        placeholder: _t('tag.placeholder', 'Add a tag and press Enter'),
        suggested: _t('tag.suggested', 'Suggested'),
        cancel: _t('common.cancel', 'Cancel'),
        save: _t('common.save', 'Save'),
        saving: _t('common.saving', 'Saving…'),
        saveFailed: _t('tag.saveFailed', 'Could not save tags. Try again.'),
        remove: _t('tag.remove', 'Remove'),
      },
      onClose: () => {
        if (editor?.host === pop) closeTagEditor();
      },
      onSave: async (next) => {
        const active = editor;
        if (!active || active.host !== pop) return;
        if (tags.length === next.length && tags.every((tag, index) => tag === next[index])) return;
        active.saving = true;
        try {
          await apiFetch('/api/sessions/' + encodeURIComponent(id) + '/tags', {
            method: 'PUT',
            body: { tags: next },
          });
          const current = findServerSessionIndex(id);
          if (current >= 0) serverCache.sessions[current].tags = next;
          _renderRecents();
        } catch (error) {
          reportSwallow(error, 'session/organize.saveTags');
          throw error;
        } finally {
          active.saving = false;
        }
      },
    }),
  );
  editor = {
    host: pop,
    restoreFocus: row?.querySelector('.recent-item-overflow') ?? row,
    saving: false,
    dispose: () => {
      document.removeEventListener('click', dismiss, true);
      window.removeEventListener('resize', position);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
      root.destroy();
      pop.remove();
    },
  };
  // Capture observes outside clicks even if its destination consumes them.
  // The click that opened the editor has already passed the capture phase.
  document.addEventListener('click', dismiss, true);
  window.addEventListener('resize', position);
  viewport?.addEventListener('resize', position);
  viewport?.addEventListener('scroll', position);
}

/** Cycle the current conversation through the cached projects. */
export function cycleActiveProject(): void {
  const projects = getCachedProjects();
  if (!projects.length) return;
  const current = sessionStore.getState().currentProjectId;
  let idx = -1;
  if (current)
    idx = projects.findIndex(function (p) {
      return p.id === current;
    });
  const next = projects[(idx + 1) % projects.length];
  if (!next) return;
  /* Move current chat to the next project. */
  dispatchSession({ type: 'session/set', key: 'currentProjectId', value: next.id });
  const sessionId = sessionStore.getState().currentSessionId as string | null;
  if (sessionId) {
    /* The try/catch that used to wrap this call could never see a failure:
       apiFetch() is async, so a rejected PATCH escaped as an unhandled
       rejection. Attach the handler to the promise itself; the
       flushRecentsReconcile() below reconciles the list either way. */
    Promise.resolve()
      .then(function () {
        return apiFetch('/api/sessions/' + encodeURIComponent(sessionId), {
          method: 'PATCH',
          body: { projectId: next.id },
        });
      })
      .catch(function (err) {
        console.warn(
          '[projects] failed to move session to project:',
          (err as { message?: string } | null)?.message || err,
        );
      });
  }
  flushRecentsReconcile();
  _renderRecents();
  if (typeof showToast === 'function')
    showToast(_t('toast.projectSwitched').replace('{name}', next.name));
}
