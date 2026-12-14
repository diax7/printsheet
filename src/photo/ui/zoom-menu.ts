/**
 * The Photo Editor's zoom menu: Fit, 100%, Print size (the design at its printed size on this
 * screen) and Calibrate… (the bank card match that Print size needs once).
 */
import { toast } from '@/editor/dom';
import { closeMenu, isMenuOpenFrom, openMenu } from '@/editor/menu';
import { calibrateScreen } from '@/photo/ui/calibrate';
import { loadScreenPxPerMm, saveScreenPxPerMm } from '@/prefs';

export interface ZoomActions {
  fit(): void;
  actual(): void;
  printSize(): void;
  calibrate(): void;
}

/** Asks for the card match and saves it; resolves to it, or null on Cancel. */
export async function calibrate(): Promise<number | null> {
  const next = await calibrateScreen(loadScreenPxPerMm());
  if (next !== null && !saveScreenPxPerMm(next)) {
    toast('The calibration could not be saved in this browser.', 'error');
  }
  return next;
}

/**
 * Screen px per root px for the printed size, calibrating first when this screen never was, or
 * null when the calibration was cancelled.
 */
export async function printSizeScale(mmPerRootPx: number): Promise<number | null> {
  const pxPerMm = loadScreenPxPerMm() ?? (await calibrate());
  return pxPerMm === null ? null : pxPerMm * mmPerRootPx;
}

/** The zoom label: Fit, Print size while the view is at it, else the percent. */
export function zoomLabel(fit: boolean, scale: number, printScale: number | null): string {
  if (fit) return 'Fit';
  if (printScale !== null && Math.abs(scale - printScale) <= printScale * 1e-9) return 'Print size';
  return `${Math.round(scale * 100)}%`;
}

/** Opens the menu over the zoom value, or closes it when it is open. */
export function toggleZoomMenu(button: HTMLElement, keyboard: boolean, act: ZoomActions): void {
  if (isMenuOpenFrom(button)) {
    closeMenu();
    return;
  }
  button.setAttribute('aria-expanded', 'true');
  openMenu({
    label: 'Zoom',
    entries: [
      { label: 'Fit', title: 'Ctrl+0', run: act.fit },
      { label: '100%', title: 'Ctrl+1', run: act.actual },
      { label: 'Print size', title: 'Ctrl+2', run: act.printSize },
      { label: 'Calibrate…', run: act.calibrate },
    ],
    at: button,
    prefer: 'above',
    returnFocus: button,
    focusFirst: keyboard,
    onClose: () => button.setAttribute('aria-expanded', 'false'),
  });
}
