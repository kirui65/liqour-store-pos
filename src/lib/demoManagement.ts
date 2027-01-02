import { supabase } from './supabase';

export type DemoEntityKind = 'business' | 'account';
export type DemoAction = 'mark_demo' | 'mark_live' | 'delete';

export async function manageDemoEntity(kind: DemoEntityKind, id: string, action: DemoAction, confirmation?: string) {
  const { error } = await supabase.rpc('manage_demo_entity', {
    p_kind: kind,
    p_id: id,
    p_action: action,
    ...(confirmation !== undefined ? { p_confirmation: confirmation } : {}),
  });
  if (error) throw new Error(error.message || 'Could not update this demo. Please try again.');
}
