/** Tool and activity names resolve to the same local interface glyphs as buttons.
 * Render only requested roles: serializing every SDK path on startup is wasteful. */
import { interfaceIcon, type InterfaceIconName } from './interfaceIcons';

const toolRoles = new Map<string, InterfaceIconName>([
  ['web_search', 'webSearch'],
  ['image_search', 'image'],
  ['arxiv_search', 'webSearch'],
  ['zotero_search', 'search'],
  ['notion_search_pages', 'search'],
  ['web_fetch', 'globe'],
  ['WebFetch', 'globe'],
  ['code_interpreter', 'code'],
  ['Code', 'code'],
  ['create_document', 'tasks'],
  ['github_list_repos', 'branch'],
  ['gitee_list_repos', 'branch'],
  ['Read', 'read'],
  ['Glob', 'read'],
  ['Grep', 'read'],
  ['read_attachment', 'read'],
  ['Write', 'edit'],
  ['Edit', 'edit'],
  ['Bash', 'terminal'],
  ['save_memory', 'bookmark'],
  ['create_site', 'site'],
  ['image', 'image'],
  ['read_image', 'image'],
]);

const connectorNames = new Set([
  'github_identity',
  'gmail_search',
  'google_calendar_list_events',
  'todoist_list_tasks',
  'gitlab_identity',
  'qq_mail_search',
]);

const categoryRoles = new Map<string, InterfaceIconName>([
  ['search', 'search'],
  ['fetch', 'globe'],
  ['code', 'code'],
  ['visual', 'analyze'],
  ['plan', 'tasks'],
  ['spec', 'notebookCheck'],
  ['agent', 'agent'],
  ['read', 'read'],
  ['write', 'edit'],
  ['memory', 'bookmark'],
  ['site', 'site'],
  ['connector', 'link'],
  ['image', 'image'],
]);

const markup = new Map<InterfaceIconName, string>();
function cachedIcon(role: InterfaceIconName): string {
  let icon = markup.get(role);
  if (!icon) {
    icon = interfaceIcon(role);
    markup.set(role, icon);
  }
  return icon;
}

export function toolIcon(name: string): string {
  const role =
    toolRoles.get(name) ??
    (name.startsWith('oc_') || connectorNames.has(name) ? 'link' : 'activityTools');
  return cachedIcon(role);
}

/** Mixed runs have no single activity; label them with the neutral tools glyph. */
export function categoryIcon(category: string): string {
  return cachedIcon(categoryRoles.get(category) ?? 'activityTools');
}
