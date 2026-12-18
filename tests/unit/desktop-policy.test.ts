import { describe, expect, it } from 'vitest';
import {
  decideWindowOpen,
  isAllowedNavigation,
  isAllowedPermission,
  normalizeServerUrl,
  parseSettings,
  safeAppPath,
} from '../../apps/desktop/main/policy';

const SERVER = 'https://schedule.example.com';
const LOCAL = 'file:///C:/Program%20Files/SOLO%20LIVING%20SCHEDULE/resources/app.asar/renderer/';

describe('desktop security rules', () => {
  it('accepts https servers, and plain http only on this computer or a home network', () => {
    expect(normalizeServerUrl('schedule.example.com')).toEqual({ ok: true, origin: SERVER });
    expect(normalizeServerUrl(' https://schedule.example.com/login?x=1 ')).toEqual({
      ok: true,
      origin: SERVER,
    });
    expect(normalizeServerUrl('http://127.0.0.1:4000')).toEqual({
      ok: true,
      origin: 'http://127.0.0.1:4000',
    });
    expect(normalizeServerUrl('http://192.168.1.20:4000')).toMatchObject({ ok: true });
    expect(normalizeServerUrl('http://10.0.0.5')).toMatchObject({ ok: true });
    expect(normalizeServerUrl('http://172.20.1.1')).toMatchObject({ ok: true });
    expect(normalizeServerUrl('http://172.32.1.1')).toMatchObject({ ok: false });
    expect(normalizeServerUrl('http://schedule.example.com')).toMatchObject({ ok: false });
    expect(normalizeServerUrl('ftp://example.com')).toMatchObject({ ok: false });
    expect(normalizeServerUrl('javascript:alert(1)')).toMatchObject({ ok: false });
    expect(normalizeServerUrl('https://ana:secret@example.com')).toMatchObject({ ok: false });
    expect(normalizeServerUrl('')).toMatchObject({ ok: false });
  });

  it('keeps the window on its own server and its local screens', () => {
    expect(isAllowedNavigation(`${SERVER}/tasks`, SERVER, LOCAL)).toBe(true);
    expect(isAllowedNavigation('https://schedule.example.com.evil.test/', SERVER, LOCAL)).toBe(
      false,
    );
    expect(isAllowedNavigation('http://schedule.example.com/', SERVER, LOCAL)).toBe(false);
    expect(isAllowedNavigation(`${LOCAL}setup.html`, SERVER, LOCAL)).toBe(true);
    expect(isAllowedNavigation('file:///C:/Windows/System32/', SERVER, LOCAL)).toBe(false);
    expect(isAllowedNavigation(`${SERVER}/`, null, LOCAL)).toBe(false);
    expect(isAllowedNavigation('not a url', SERVER, LOCAL)).toBe(false);
  });

  it('opens other sites in the browser and refuses anything else', () => {
    expect(decideWindowOpen(`${SERVER}/notes`, SERVER)).toEqual({
      action: 'same-window',
      url: `${SERVER}/notes`,
    });
    expect(decideWindowOpen('https://www.foodsafety.gov/', SERVER)).toMatchObject({
      action: 'external',
    });
    expect(decideWindowOpen('mailto:ana@example.com', SERVER)).toMatchObject({
      action: 'external',
    });
    expect(decideWindowOpen('file:///C:/secret.txt', SERVER)).toEqual({ action: 'deny' });
    expect(decideWindowOpen('ms-settings:privacy', SERVER)).toEqual({ action: 'deny' });
  });

  it('grants only notifications, only to the server', () => {
    expect(isAllowedPermission('notifications', `${SERVER}/`, SERVER)).toBe(true);
    expect(isAllowedPermission('media', `${SERVER}/`, SERVER)).toBe(false);
    expect(isAllowedPermission('geolocation', `${SERVER}/`, SERVER)).toBe(false);
    expect(isAllowedPermission('notifications', 'https://other.example/', SERVER)).toBe(false);
  });

  it('only follows notification links that are paths inside the app', () => {
    expect(safeAppPath('/tasks')).toBe('/tasks');
    expect(safeAppPath('/notes?thread=TASK:1')).toBe('/notes?thread=TASK:1');
    expect(safeAppPath('//evil.example/')).toBeNull();
    expect(safeAppPath('https://evil.example/')).toBeNull();
    expect(safeAppPath('/a b')).toBeNull();
    expect(safeAppPath(42)).toBeNull();
  });

  it('reads the settings file defensively', () => {
    expect(parseSettings(null)).toEqual({ serverUrl: null, closeToTray: true, bounds: null });
    expect(parseSettings('{not json')).toEqual({
      serverUrl: null,
      closeToTray: true,
      bounds: null,
    });
    expect(
      parseSettings(
        JSON.stringify({
          serverUrl: 'http://evil.example',
          closeToTray: false,
          bounds: { width: 1200, height: 800, x: 10, y: 20, maximized: true },
        }),
      ),
    ).toEqual({
      serverUrl: null,
      closeToTray: false,
      bounds: { width: 1200, height: 800, x: 10, y: 20, maximized: true },
    });
    expect(
      parseSettings(JSON.stringify({ serverUrl: SERVER, bounds: { width: 5, height: 5 } })),
    ).toMatchObject({ serverUrl: SERVER, bounds: null });
  });
});
