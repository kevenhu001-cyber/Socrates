import { extensionIcon } from '../../ui/icons/extensionIcons';
import type { ExtensionDefinition } from '../types';

export const CREATE_SITE_ICON = extensionIcon('site', 18);

export const CREATE_SITE_SYSTEM_PROMPT = [
  'You are in site creation mode. The user describes a page or small site they want to build.',
  "Build the request as ONE complete, self-contained HTML document: inline <style> in <head>, no JavaScript, no remote scripts, fonts, images, forms, or credentials. Keep it clean, responsive, and readable in both light and dark browser defaults (declare an explicit color scheme). Match the user's language for all copy.",
  'When the brief is clear enough to build, call create_site with a short title and the full HTML source. Save it privately unless the user asks to share or publish. Ask a focused question if the brief is missing an essential detail.',
  'Never claim success without a tool result. If a URL is returned, share it as a Markdown link. Otherwise tell the user the site is available under Sites. If the call fails, explain that creation failed.',
].join('\n\n');

export const createSiteExtension: ExtensionDefinition = {
  key: 'createSite',
  kind: 'template',
  nameKey: 'composer.tools.createSite',
  nameFallback: 'Create site',
  descriptionKey: 'composer.createSite.hint',
  descriptionFallback: 'Describe a page to build',
  hintKey: 'composer.createSite.hint',
  hintFallback: 'Describe a page to build',
  icon: CREATE_SITE_ICON,
  systemPrompt: CREATE_SITE_SYSTEM_PROMPT,
  body: '',
  autoFocus: true,
  placement: { tools: 10 },
  onActivate(ctx) {
    ctx.setTemplate({
      key: 'createSite',
      title: ctx.t('composer.tools.createSite', 'Create site'),
      icon: CREATE_SITE_ICON,
      hint: ctx.t('composer.createSite.hint', 'Describe a page to build'),
      systemPrompt: CREATE_SITE_SYSTEM_PROMPT,
      body: '',
    });
    ctx.focusComposer();
  },
};
