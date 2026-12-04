/** Invoice numbers come from the server for a logged-in studio, so two phones never print the same number. */
import { supabase } from './supabase';

export class InvoiceError extends Error {}

export async function claimInvoiceNo(sid: string, bookingId: string): Promise<string> {
  const { data, error } = await supabase().rpc('claim_invoice_no', { sid, bid: bookingId });
  if (error) {
    if (/failed to fetch|network/i.test(error.message))
      throw new InvoiceError('No internet. An invoice number needs internet (so two phones never give the same number).');
    if (/booking not found/i.test(error.message))
      throw new InvoiceError('This booking is not in the cloud yet. Wait for sync (green chip), then try again.');
    if (/not allowed/i.test(error.message)) throw new InvoiceError('Only the owner or a manager can make invoices.');
    throw new InvoiceError('Could not get an invoice number. Try again.');
  }
  const no = typeof data === 'string' ? data : '';
  if (!no) throw new InvoiceError('Could not get an invoice number. Try again.');
  return no;
}
