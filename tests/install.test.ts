import { describe, expect, it } from 'vitest';
import { installWay, type InstallEnv } from '../src/ui/install';

// user agents as the browsers send them (2026)
const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
  firefoxAndroid: 'Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0',
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0',
  safariMac17: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
  safariMac16: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1',
  // an iPad asks for desktop sites, so it says Macintosh: only its touch screen gives it away
  safariIpad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
};

const env = (userAgent: string, more: Partial<InstallEnv> = {}): InstallEnv => ({
  userAgent,
  maxTouchPoints: 0,
  standalone: false,
  canPrompt: false,
  ...more,
});

describe('how this device installs the app', () => {
  it('Chrome and Edge open their own install dialog, on Windows, macOS and Android, once they offer it', () => {
    for (const ua of [UA.chromeWin, UA.edgeWin, UA.chromeMac, UA.chromeAndroid]) {
      expect(installWay(env(ua, { canPrompt: true }))).toBe('prompt');
      // until the browser says the app can be installed, there is nothing to press
      expect(installWay(env(ua))).toBe('none');
    }
  });

  it('an iPhone or an iPad adds it to the Home Screen from the Share button, in Safari and in Chrome', () => {
    expect(installWay(env(UA.safariIphone, { maxTouchPoints: 5 }))).toBe('iosShare');
    expect(installWay(env(UA.chromeIphone, { maxTouchPoints: 5 }))).toBe('iosShare');
    expect(installWay(env(UA.safariIpad, { maxTouchPoints: 5 }))).toBe('iosShare');
  });

  it('Safari on a Mac adds it to the Dock from Safari 17, and cannot before', () => {
    expect(installWay(env(UA.safariMac17))).toBe('macDock');
    expect(installWay(env(UA.safariMac16))).toBe('none');
  });

  it("Firefox on Android installs from the browser's menu; Firefox on a computer cannot install it", () => {
    expect(installWay(env(UA.firefoxAndroid, { maxTouchPoints: 5 }))).toBe('browserMenu');
    expect(installWay(env(UA.firefoxWin))).toBe('none');
  });

  it('the installed app offers nothing: it is already installed', () => {
    for (const ua of Object.values(UA))
      expect(installWay(env(ua, { standalone: true, canPrompt: true, maxTouchPoints: 5 }))).toBe('installed');
  });
});
