/**
 * Installing Court Feel as an app on the device: its own icon and window, and the game offline once
 * it has loaded (the service worker in `pwa/sw.js` keeps the files).
 *
 * Only Chrome and Edge (Windows, macOS, Linux, ChromeOS, Android) let a page open the install dialog
 * itself, and only once they have said the app can be installed (`beforeinstallprompt`). Safari, on an
 * iPhone, an iPad or a Mac, has no such call: there the button shows the two steps in the browser's own
 * menus. Firefox on a computer cannot install a web app at all, so it shows no button. A guess at a
 * browser that might install it was turned down: a button that leads nowhere is worse than none.
 */

/** how this device installs the app, or why there is no button */
export type InstallWay =
  /** running as the installed app already */
  | 'installed'
  /** the browser's own install dialog (Chrome, Edge, Samsung Internet) */
  | 'prompt'
  /** iPhone and iPad, in Safari or another browser: Share, then Add to Home Screen */
  | 'iosShare'
  /** Safari 17 or later on a Mac: File, then Add to Dock */
  | 'macDock'
  /** Firefox on Android: its menu, then Install */
  | 'browserMenu'
  /** this browser cannot install it, or has not said it can yet */
  | 'none';

export interface InstallEnv {
  userAgent: string;
  /** an iPad asking for desktop pages says "Macintosh": only its touch screen gives it away */
  maxTouchPoints: number;
  /** the page is the installed app (display-mode standalone, or `navigator.standalone` on iOS) */
  standalone: boolean;
  /** the browser has offered its install dialog and it has not been used */
  canPrompt: boolean;
}

/** Safari added "Add to Dock" in version 17 (macOS Sonoma, 2023) */
const MAC_SAFARI_DOCK_VERSION = 17;

export function installWay(env: InstallEnv): InstallWay {
  const ua = env.userAgent;
  if (env.standalone) return 'installed';
  if (env.canPrompt) return 'prompt';
  const mac = /Macintosh/.test(ua);
  // every browser on iOS 16.4 and later can add a page to the Home Screen from its Share sheet
  if (/iPhone|iPad|iPod/.test(ua) || (mac && env.maxTouchPoints > 1)) return 'iosShare';
  if (/Android/.test(ua) && /Firefox\//.test(ua)) return 'browserMenu';
  const safari = /Safari\//.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua);
  const version = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0);
  if (mac && safari && version >= MAC_SAFARI_DOCK_VERSION) return 'macDock';
  return 'none';
}

/** what the button's note says for a way that the player does in the browser's own menus */
export const INSTALL_STEPS: Record<'iosShare' | 'macDock' | 'browserMenu', { title: string; steps: string[]; note?: string }> = {
  iosShare: {
    title: 'Add Court Feel to your Home Screen',
    steps: ['Tap Share (the square with the arrow).', 'Choose Add to Home Screen.'],
    note: 'Open it from its icon: full screen, and offline once it has loaded. The app keeps its own settings, apart from Safari.',
  },
  macDock: {
    title: 'Add Court Feel to your Dock',
    steps: ['In the menu bar, choose File.', 'Choose Add to Dock.'],
    note: 'It opens in its own window, and plays offline once it has loaded.',
  },
  browserMenu: {
    title: 'Install Court Feel',
    steps: ["Open the browser's menu (⋮).", 'Choose Install, or Add to Home screen.'],
    note: 'Open it from its icon: it plays full screen, and offline once it has loaded.',
  },
};

/** the event Chrome and Edge fire when the app can be installed (not in the DOM types yet) */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * This page's way to install, kept up to date: the browser can offer its dialog at any moment after
 * load, and the app can be installed from the browser's own menu while the page is open.
 */
export class InstallOffer {
  private deferred: BeforeInstallPromptEvent | null = null;
  private installed = false;
  private listeners: (() => void)[] = [];

  constructor() {
    window.addEventListener('beforeinstallprompt', (e) => {
      // keep the browser's own mini bar away: the button on Home is the offer
      e.preventDefault();
      this.deferred = e as BeforeInstallPromptEvent;
      this.changed();
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.installed = true;
      this.changed();
    });
  }

  get way(): InstallWay {
    let standalone = false;
    try {
      standalone =
        matchMedia('(display-mode: standalone)').matches ||
        matchMedia('(display-mode: minimal-ui)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
    } catch {
      /* no matchMedia */
    }
    return installWay({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints ?? 0,
      standalone: standalone || this.installed,
      canPrompt: this.deferred !== null,
    });
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  /** open the browser's install dialog; it can be used once, and the browser offers it again if it wants */
  async prompt(): Promise<void> {
    const e = this.deferred;
    if (!e) return;
    this.deferred = null;
    try {
      await e.prompt();
      await e.userChoice;
    } catch {
      /* the dialog could not open */
    }
    this.changed();
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }
}
