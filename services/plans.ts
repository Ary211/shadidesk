/** Plan calls (studio_features / request_pro) and the admin's plan + freelancer controls. The server checks who may. */
import { parsePlan, type PlanKey, type StudioPlan } from '@/lib/plans';
import { supabase } from './supabase';

export class PlanError extends Error {}

function fail(e: unknown): never {
  const m = (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)).toLowerCase();
  if (/admins only|not allowed/.test(m)) throw new PlanError('Not allowed.');
  throw new PlanError(/fetch|network/.test(m) ? 'No internet. Try again when online.' : 'Could not reach the server. Try again.');
}

async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await supabase()
    .rpc(fn, args)
    .then((r) => r, fail);
  if (error) fail(error);
  return data;
}

export const studioPlan = async (sid: string): Promise<StudioPlan> => parsePlan(await rpc('studio_features', { sid }));
export const requestPro = (sid: string) => rpc('request_pro', { sid });

export interface AdminStudio {
  id: string;
  name: string;
  city: string;
  plan: PlanKey;
  validUntil: string;
  requested: boolean;
  members: number;
}

export async function adminStudios(q: string): Promise<AdminStudio[]> {
  const d = await rpc('admin_studios', { q: q.trim() });
  return (Array.isArray(d) ? d : []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    name: String(r.name ?? ''),
    city: String(r.city ?? ''),
    plan: r.plan === 'pro' ? 'pro' : 'free',
    validUntil: typeof r.valid_until === 'string' ? r.valid_until.slice(0, 10) : '',
    requested: r.requested === true,
    members: Number(r.members ?? 0),
  }));
}

export const adminSetPlan = (sid: string, plan: PlanKey, until: string, note: string) =>
  rpc('admin_set_plan', { sid, new_plan: plan, until: until || null, why: note.trim() });

export interface AdminFreelancer {
  id: string;
  name: string;
  city: string;
  roles: string[];
  phone: string;
  verified: boolean;
  suspended: boolean;
  hidden: boolean;
  rating: number | null;
  ratings: number;
  reports: number;
}

export async function adminFreelancers(q: string): Promise<AdminFreelancer[]> {
  const d = await rpc('admin_freelancers', { q: q.trim() });
  return (Array.isArray(d) ? d : []).map((r: Record<string, unknown>) => ({
    id: String(r.user_id),
    name: String(r.name ?? ''),
    city: String(r.city ?? ''),
    roles: Array.isArray(r.roles) ? r.roles.map(String) : [],
    phone: String(r.phone ?? ''),
    verified: r.verified === true,
    suspended: r.suspended === true,
    hidden: r.hidden === true,
    rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
    ratings: Number(r.ratings ?? 0),
    reports: Number(r.reports ?? 0),
  }));
}

export const adminSetFreelancer = (fid: string, verified: boolean | null, suspended: boolean | null) =>
  rpc('admin_set_freelancer', { fid, is_verified: verified, is_suspended: suspended });

export interface AdminReport {
  id: string;
  studio: string;
  freelancer: string;
  reason: string;
  createdAt: string;
}

export async function adminReports(): Promise<AdminReport[]> {
  const d = await rpc('admin_reports');
  return (Array.isArray(d) ? d : []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    studio: String(r.studio ?? ''),
    freelancer: String(r.freelancer ?? ''),
    reason: String(r.reason ?? ''),
    createdAt: String(r.created_at ?? ''),
  }));
}

export const adminCloseReport = (id: string) => rpc('admin_close_report', { report_id: id });
