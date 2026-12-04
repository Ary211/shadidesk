/**
 * The app's name in ONE place. Change these values to rename the app everywhere:
 * app name on the phone (app.config.ts), headers, receipts, PDFs and the receipt WhatsApp message.
 * After changing `monogram`, re-run `python3 scripts/make-icons.py` to redraw the icon and splash.
 *
 * NOT here on purpose: the Android package id (com.shaadidesk.app), Expo slug and backup-file id.
 * Changing those makes a different app on the phone (no update over the old one, data left behind).
 */
export const BRAND = {
  name: 'Bayana',
  tagline: 'Booking se payment tak',
  /** Letter(s) drawn in the app icon and splash. */
  monogram: 'B',
  /** Receipt numbers: BAY-2026-0001 */
  receiptPrefix: 'BAY',
} as const;
