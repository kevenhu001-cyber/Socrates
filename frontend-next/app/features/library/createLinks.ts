import { FilePresentationIcon, FileTextIcon, ListIcon } from '../../ui/icons';

export const libraryCreateLinks = [
  { to: '/library?new=doc', Icon: FileTextIcon, label: { en: 'Document', zh: '文档' } },
  { to: '/library?new=slides', Icon: FilePresentationIcon, label: { en: 'Slides', zh: '幻灯片' } },
  { to: '/library?new=checklist', Icon: ListIcon, label: { en: 'Checklist', zh: '清单' } },
] as const;
