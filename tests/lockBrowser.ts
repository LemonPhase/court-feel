import { vi } from 'vitest';
import { Input } from '../src/core/input';

/**
 * How a scripted browser answers a requestPointerLock call: 'grant', 'refuse' (the promise rejects),
 * 'unsupported' (it rejects only when unadjustedMovement is asked for), or 'event' (it returns
 * nothing, like Firefox).
 */
export type Answer = 'grant' | 'refuse' | 'unsupported' | 'event';

/**
 * Input against a scripted browser. `answer` decides each requestPointerLock call, and `setLock`
 * is the browser taking or releasing the pointer (a user's Esc is `setLock(false)`). The caller
 * ends with `vi.unstubAllGlobals()`.
 */
export function lockBrowser(answer: () => Answer) {
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, exitPointerLock() {} });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', doc);
  const el = new EventTarget() as EventTarget & { requestPointerLock?: (o?: object) => Promise<void> | undefined };
  const calls: (object | undefined)[] = [];
  const setLock = (locked: boolean) => {
    doc.pointerLockElement = locked ? el : null;
    doc.dispatchEvent(new Event('pointerlockchange'));
  };
  el.requestPointerLock = (opts?: object) => {
    calls.push(opts);
    const a = answer();
    if (a === 'event') return undefined;
    if (a === 'refuse' || (a === 'unsupported' && opts)) {
      // Chrome rejects the promise and also fires pointerlockerror
      doc.dispatchEvent(new Event('pointerlockerror'));
      return Promise.reject(new Error('refused'));
    }
    queueMicrotask(() => setLock(true));
    return Promise.resolve();
  };
  const input = new Input(el as unknown as HTMLElement);
  return { input, doc, el, calls, setLock };
}

/** let the browser's answer (a promise, then a retry without unadjustedMovement) arrive */
export const settle = () => new Promise((r) => setTimeout(r, 0));
