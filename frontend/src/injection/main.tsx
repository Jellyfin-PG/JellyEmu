import { createRoot } from 'react-dom/client';
import { HeroUIProvider } from '@heroui/react';
import { domObserver } from './services/domObserver';
import { GameDetailActionRow } from './components/GameDetailActionRow';
import { GameDetailMiscInfo } from './components/GameDetailMiscInfo';
import { GameDetailAchievements } from './components/GameDetailAchievements';
import { GameDetailSaveSlots } from './components/GameDetailSaveSlots';
import { ClientSettingsPage } from './components/ClientSettingsPage';
import { GlobalSaveBrowserPage } from './components/GlobalSaveBrowserPage';
import { ProfilePage } from './components/ProfilePage';
import { avatarDecorator } from './services/avatarDecorator';
import { injectionService } from './services/injectionService';
import { playbackInterceptor } from './services/playbackInterceptor';
import { initSafeWakeLock } from '../shared/wakeLock';
import '../shared/i18n';
import '../index.css';

initSafeWakeLock();

console.log('[JellyEmu] Web Injection Active');

export function initInjection() {
  // Initialize global playback interceptor
  playbackInterceptor.init();

  // Preferences menu navigation integration & MuiAvatar decorator
  domObserver.observePreferencesMenu();
  avatarDecorator.init();

  // Full page navigation integration for #/jellyemu-profile, #/jellyemu-settings and #/jellyemu-saves
  // Track which elements JellyEmu has hidden so we only restore those — never touch
  // .hide on elements Jellyfin's ring buffer is managing.
  const jellyemuHiddenElements = new Set<Element>();

  const handlePageRoutes = () => {
    const hash = window.location.hash || '';

    const settingsPage = document.getElementById('jellyemu-settings-page');
    const savesPage = document.getElementById('jellyemu-saves-page');
    const profilePage = document.getElementById('jellyemu-profile-page');

    // JellyEmu profile page (#/jellyemu-profile)
    if (hash.startsWith('#/jellyemu-profile')) {
      if (settingsPage) {
        settingsPage.classList.add('hide');
        settingsPage.style.display = 'none';
      }
      if (savesPage) {
        savesPage.classList.add('hide');
        savesPage.style.display = 'none';
      }

      const parentContainer = document.querySelector('.view-manager') ||
                              document.querySelector('.mainAnimatedPages') ||
                              document.querySelector('.skinBody') ||
                              document.body;

      let page = profilePage as HTMLElement | null;
      if (!page) {
        page = document.createElement('div');
        page.id = 'jellyemu-profile-page';
        page.className = 'page libraryPage noSecondaryNavPage mainAnimatedPage';
        page.setAttribute('data-title', 'JellyEmu Profile');
        page.setAttribute('data-backbutton', 'true');
        page.innerHTML = '<div id="je-profile-page-mount"></div>';
        parentContainer.appendChild(page);

        const mountPoint = page.querySelector('#je-profile-page-mount');
        if (mountPoint) {
          createRoot(mountPoint).render(
            <HeroUIProvider>
              <div className="dark text-foreground min-h-screen">
                <ProfilePage />
              </div>
            </HeroUIProvider>
          );
        }
      }

      page.classList.remove('hide');
      page.style.display = 'block';

      document.querySelectorAll('.mainAnimatedPages > .page, .skinBody > .page').forEach(p => {
        if (p.id !== 'jellyemu-profile-page' && p.id !== 'jellyemu-settings-page' && p.id !== 'jellyemu-saves-page') {
          if (!p.classList.contains('hide')) {
            p.classList.add('hide');
            jellyemuHiddenElements.add(p);
          }
        }
      });

      document.title = 'JellyEmu Profile';
      const headerTitle = document.querySelector('.skinHeader .pageTitle');
      if (headerTitle) headerTitle.textContent = 'JellyEmu Profile';

      return;
    }

    // JellyEmu settings page (#/jellyemu-settings)
    if (hash.startsWith('#/jellyemu-settings')) {
      if (profilePage) {
        profilePage.classList.add('hide');
        profilePage.style.display = 'none';
      }
      if (savesPage) {
        savesPage.classList.add('hide');
        savesPage.style.display = 'none';
      }

      const parentContainer = document.querySelector('.view-manager') ||
                              document.querySelector('.mainAnimatedPages') ||
                              document.querySelector('.skinBody') ||
                              document.body;

      let page = settingsPage as HTMLElement | null;
      if (!page) {
        page = document.createElement('div');
        page.id = 'jellyemu-settings-page';
        page.className = 'page libraryPage noSecondaryNavPage mainAnimatedPage';
        page.setAttribute('data-title', 'JellyEmu Settings');
        page.setAttribute('data-backbutton', 'true');
        page.innerHTML = '<div id="je-settings-page-mount"></div>';
        parentContainer.appendChild(page);

        const mountPoint = page.querySelector('#je-settings-page-mount');
        if (mountPoint) {
          createRoot(mountPoint).render(
            <HeroUIProvider>
              <div className="dark text-foreground min-h-screen">
                <ClientSettingsPage />
              </div>
            </HeroUIProvider>
          );
        }
      }

      page.classList.remove('hide');
      page.style.display = 'block';

      // Hide non-JellyEmu pages, tracking what WE hid
      document.querySelectorAll('.mainAnimatedPages > .page, .skinBody > .page').forEach(p => {
        if (p.id !== 'jellyemu-profile-page' && p.id !== 'jellyemu-settings-page' && p.id !== 'jellyemu-saves-page') {
          if (!p.classList.contains('hide')) {
            p.classList.add('hide');
            jellyemuHiddenElements.add(p);
          }
        }
      });

      document.title = 'JellyEmu Settings';
      const headerTitle = document.querySelector('.skinHeader .pageTitle');
      if (headerTitle) headerTitle.textContent = 'JellyEmu Settings';

      return;
    }

    // B. Save State Browser Page (#/jellyemu-saves)
    if (hash.startsWith('#/jellyemu-saves')) {
      if (profilePage) {
        profilePage.classList.add('hide');
        profilePage.style.display = 'none';
      }
      if (settingsPage) {
        settingsPage.classList.add('hide');
        settingsPage.style.display = 'none';
      }

      const parentContainer = document.querySelector('.view-manager') ||
                              document.querySelector('.mainAnimatedPages') ||
                              document.querySelector('.skinBody') ||
                              document.body;

      let page = savesPage as HTMLElement | null;
      if (!page) {
        page = document.createElement('div');
        page.id = 'jellyemu-saves-page';
        page.className = 'page libraryPage noSecondaryNavPage mainAnimatedPage';
        page.setAttribute('data-title', 'JellyEmu Save Browser');
        page.setAttribute('data-backbutton', 'true');
        page.innerHTML = '<div id="je-saves-page-mount"></div>';
        parentContainer.appendChild(page);

        const mountPoint = page.querySelector('#je-saves-page-mount');
        if (mountPoint) {
          createRoot(mountPoint).render(
            <HeroUIProvider>
              <div className="dark text-foreground min-h-screen">
                <GlobalSaveBrowserPage />
              </div>
            </HeroUIProvider>
          );
        }
      }

      page.classList.remove('hide');
      page.style.display = 'block';
      window.dispatchEvent(new CustomEvent('jellyemu-saves-refresh'));

      // Hide non-JellyEmu pages, tracking what WE hid
      document.querySelectorAll('.mainAnimatedPages > .page, .skinBody > .page').forEach(p => {
        if (p.id !== 'jellyemu-profile-page' && p.id !== 'jellyemu-saves-page' && p.id !== 'jellyemu-settings-page') {
          if (!p.classList.contains('hide')) {
            p.classList.add('hide');
            jellyemuHiddenElements.add(p);
          }
        }
      });

      document.title = 'JellyEmu Save Browser';
      const headerTitle = document.querySelector('.skinHeader .pageTitle');
      if (headerTitle) headerTitle.textContent = 'JellyEmu Save Browser';

      return;
    }

    // C. Non-JellyEmu routes: Hide our custom pages and restore only what WE hid
    if (profilePage) {
      profilePage.classList.add('hide');
      profilePage.style.display = 'none';
    }
    if (settingsPage) {
      settingsPage.classList.add('hide');
      settingsPage.style.display = 'none';
    }
    if (savesPage) {
      savesPage.classList.add('hide');
      savesPage.style.display = 'none';
    }

    // Only restore pages that JellyEmu explicitly hid — never broad-remove .hide
    jellyemuHiddenElements.forEach(p => {
      if (p.isConnected) {
        p.classList.remove('hide');
      }
    });
    jellyemuHiddenElements.clear();
  };

  handlePageRoutes();
  window.addEventListener('hashchange', handlePageRoutes);
  window.addEventListener('popstate', handlePageRoutes);
  document.addEventListener('viewshow', handlePageRoutes);
  document.addEventListener('pageshow', handlePageRoutes);

  // Observe detail pages (action button + misc info pills)
  domObserver.observeDetailPages(({ page, itemId, buttonContainer, miscInfoContainer }) => {
    const userId = injectionService.getCurrentUserId();
    if (userId) {
      injectionService.getItem(userId, itemId).then((item: any) => {
        const tags: string[] = item?.Tags || [];
        const isGame = tags.includes('JellyEmu');
        if (!isGame) return;

        page.classList.add('jellyemu-game-page');

        // Hide native Jellyfin video/audio playback buttons
        page.querySelectorAll('button[data-action="resume"], button[data-action="play"], .btnPlay, .btnPlaySimple, .playButton, .btnPlayTrailer').forEach(el => {
          (el as HTMLElement).style.setProperty('display', 'none', 'important');
        });

        // Mount Play Icon Button
        if (buttonContainer && !page.querySelector('.je-action-row-mounted')) {
          const mountPoint = document.createElement('div');
          mountPoint.className = 'je-action-row-mounted je-react-mounted inline-flex items-center';
          buttonContainer.insertBefore(mountPoint, buttonContainer.firstChild);

          createRoot(mountPoint).render(
            <HeroUIProvider>
              <div className="dark text-foreground inline-flex items-center">
                <GameDetailActionRow itemId={itemId} />
              </div>
            </HeroUIProvider>
          );
        }

        // Mount Media Info Pills
        if (miscInfoContainer && !page.querySelector('.je-misc-info-mounted')) {
          const miscMountPoint = document.createElement('div');
          miscMountPoint.className = 'je-misc-info-mounted je-react-mounted';
          miscMountPoint.style.display = 'contents';
          miscInfoContainer.appendChild(miscMountPoint);

          createRoot(miscMountPoint).render(
            <HeroUIProvider>
              <div className="dark text-foreground">
                <GameDetailMiscInfo
                  itemId={itemId}
                  tags={tags}
                  providerIds={item?.ProviderIds || {}}
                />
              </div>
            </HeroUIProvider>
          );
        }

        // Mount Save States (1x5 row) and RetroAchievements Group after .itemDetailsGroup
        const detailsGroup = page.querySelector('.itemDetailsGroup') as HTMLElement | null;
        if (detailsGroup && detailsGroup.parentElement) {
          let insertAfter: Element = detailsGroup;

          if (!page.querySelector('.je-save-slots-group-mounted')) {
            const slotsMountPoint = document.createElement('div');
            slotsMountPoint.className = 'je-save-slots-group-mounted je-react-mounted';
            detailsGroup.parentElement.insertBefore(slotsMountPoint, insertAfter.nextSibling);
            insertAfter = slotsMountPoint;

            createRoot(slotsMountPoint).render(
              <HeroUIProvider>
                <div className="dark text-foreground">
                  <GameDetailSaveSlots itemId={itemId} />
                </div>
              </HeroUIProvider>
            );
          } else {
            insertAfter = page.querySelector('.je-save-slots-group-mounted') || detailsGroup;
          }

          const raGameId = item?.ProviderIds?.RetroAchievements || item?.ProviderIds?.retroachievements || '';
          if (raGameId && !page.querySelector('.je-ra-group-mounted')) {
            const raMountPoint = document.createElement('div');
            raMountPoint.className = 'je-ra-group-mounted je-react-mounted';
            detailsGroup.parentElement.insertBefore(raMountPoint, insertAfter.nextSibling);

            createRoot(raMountPoint).render(
              <HeroUIProvider>
                <div className="dark text-foreground">
                  <GameDetailAchievements itemId={itemId} raGameId={raGameId} />
                </div>
              </HeroUIProvider>
            );
          }
        }
      }).catch(() => {});
    }
  });

  // Observe game cards in library grids
  domObserver.observeCards();

  // Patch context menus (action sheets)
  domObserver.observeActionSheets();

  // Window message & BroadcastChannel lifecycle handling (only clean up JellyEmu's own overlays)
  const cleanupOverlays = () => {
    document.querySelectorAll('#jellyemu-iframe, .jellyemu-overlay').forEach(el => el.remove());
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
  };

  try {
    const exitChannel = new BroadcastChannel('jellyemu-exit');
    exitChannel.onmessage = (e) => {
      if (e.data === 'close-jellyemu') {
        cleanupOverlays();
      }
    };
  } catch {}

  window.addEventListener('message', (e: MessageEvent) => {
    if (e.origin !== window.location.origin) return;
    if (e.data === 'close-jellyemu') {
      cleanupOverlays();
    }
    if (e.data?.type === 'jellyemu-save-written') {
      injectionService.toast('🎮 Game state saved successfully');
    }
    if (e.data?.type === 'jellyemu-session-end') {
      const seconds = e.data.seconds || 0;
      if (seconds > 0) {
        const mins = Math.max(1, Math.round(seconds / 60));
        injectionService.toast(`⏱️ Session ended: ${mins} minute(s) played`);
      }
    }
    if (e.data?.type === 'jellyemu-screenshot') {
      injectionService.toast('📸 Screenshot captured');
    }
  });
}

function startWhenReady() {
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initInjection());
  } else {
    initInjection();
  }
}

if (typeof window !== 'undefined') {
  startWhenReady();
}
