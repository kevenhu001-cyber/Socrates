import gmailMark from '../../../../frontend/src/assets/connector-icons/gmail.svg?url';
import driveMark from '../../../../frontend/src/assets/connector-icons/googledrive.svg?url';
import calendarMark from '../../../../frontend/src/assets/connector-icons/googlecalendar.svg?url';
import slackMark from '../../../../frontend/src/assets/connector-icons/slack.svg?url';
import outlookMark from '../../../../frontend/src/assets/connector-icons/outlook.svg?url';
import linearMark from '../../../../frontend/src/assets/connector-icons/linear.svg?url';
import todoistMark from '../../../../frontend/src/assets/connector-icons/todoist.svg?url';
import githubMark from './github.svg?url';
import notionMark from './notion.svg?url';
import zoteroMark from '../../../../frontend/src/assets/connector-icons/zotero.svg?url';

const connectorMarks = new Map([
  ['github', githubMark],
  ['notion', notionMark],
  ['zotero', zoteroMark],
  ['gmail', gmailMark],
  ['googledrive', driveMark],
  ['googlecalendar', calendarMark],
  ['slack', slackMark],
  ['outlook', outlookMark],
  ['linear', linearMark],
  ['todoist', todoistMark],
]);

function markKey(id: string) {
  return id.toLowerCase().replace(/^oc_?/, '').replace(/[^a-z0-9]/g, '');
}

export function connectorMark(id: string) {
  return connectorMarks.get(markKey(id));
}

/* Marks drawn with fill="currentColor" ship black — on the dark sheet they
   vanish, so rows flag them and CSS inverts the glyph (see .mark[data-mono]). */
const monochromeMarks = new Set(['github', 'notion']);
export function connectorMarkIsMono(id: string) {
  return monochromeMarks.has(markKey(id));
}

export function toolMark(name: string) {
  const key = name.toLowerCase().replace(/^oc_?/, '');
  const [service, subservice] = key.split('_');
  return connectorMark(service) || connectorMark(service + (subservice ?? ''));
}
