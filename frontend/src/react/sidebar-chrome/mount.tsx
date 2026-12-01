/* Sidebar chrome mount — the header and user footer share module state, so
   they render under a single React root: the footer is portaled into its
   own static host element. One reconciliation tree, two DOM hosts. */

import { shellHost } from '../../ui/shellHosts.ts';
import { createPortal } from 'react-dom';

import { clearHostMounted, markHostMountedBy } from '../lib/boot/ownership';
import { createRootSlot } from '../lib/boot/ownedRoot';
import { SidebarHeader } from './SidebarHeader';
import { SidebarAccountMenu, SidebarFooter } from './SidebarFooter';
import { RecentsHeader } from './RecentsHeader';
import { SidebarRail } from '../sidebar/SidebarRail';

const rootSlot = createRootSlot('sidebar-chrome');
let portalHosts: {
  footer: HTMLElement;
  recents: HTMLElement | null;
  rail: HTMLElement | null;
} | null = null;

export function mountSidebarChrome(): void {
  const headHost = shellHost('sidebarHeader');
  const footHost = shellHost('sidebarUserRow');
  const recentsHost = document.querySelector<HTMLElement>('#sidebar .recents-top .recents-header');
  const railHost = shellHost('sidebarMobileRailRoot');
  if (!headHost || !footHost) {
    rootSlot.destroy();
    portalHosts = null;
    return;
  }
  if (
    portalHosts &&
    (portalHosts.footer !== footHost ||
      portalHosts.recents !== recentsHost ||
      portalHosts.rail !== railHost)
  )
    rootSlot.destroy();
  portalHosts = { footer: footHost, recents: recentsHost, rail: railHost };
  rootSlot.mount(
    headHost,
    <>
      <SidebarHeader />
      {createPortal(<SidebarFooter />, footHost)}
      {recentsHost ? createPortal(<RecentsHeader />, recentsHost) : null}
      {railHost
        ? createPortal(<SidebarRail account={<SidebarAccountMenu compact />} />, railHost)
        : null}
    </>,
    () => {
      // Portals append, so remove fallback markup only on the first mount.
      footHost.replaceChildren();
      recentsHost?.replaceChildren();
      markHostMountedBy(footHost, 'sidebar-chrome');
      return () => clearHostMounted(footHost);
    },
  );
}
