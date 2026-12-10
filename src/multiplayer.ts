// Browser-side contract for migration 002. Never fetch private question tables.
import { createClient } from '@supabase/supabase-js';

export type Phase = 'LOBBY' | 'RULES' | 'ROUND_INTRO' | 'QUESTION_ACTIVE' | 'ANSWER_REVEAL' | 'ROUND_RESULTS' | 'FINAL_RESULTS' | 'FINISHED';
export type Player = { id: string; name: string; avatar: string };
export type Result = { playerId: string; name: string; avatar: string; rounds: number[]; score: number; place: number };
export type Option = { text?: string; image?: string; label?: string };
export type Question = { id: string; deadlineAt: string; openedAt: string; answeredCount: number; eligibleCount: number; myAnswer: number | null; prompt?: Option; options?: Option[]; correctSlot?: number; percentages?: number[] };
export type Snapshot = { code: string; gameId: string; status: Phase; version: number; round: number; position: number; isHost: boolean; playerId: string | null; serverTime: string; players?: Player[]; question?: Question; myScore?: number; leaderboard?: Result[]; myResult?: Result };
type Membership = { playerId: string; recoveryCode?: string; existing?: boolean };

let client: ReturnType<typeof createClient> | undefined;
let authPending: Promise<void> | undefined;
function db() {
  if (!client) {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('Supabase is not configured');
    client = createClient(url, key);
  }
  return client;
}
export async function authenticate(): Promise<void> {
  if (!authPending) {
    authPending = (async () => {
      const { data, error } = await db().auth.getSession();
      if (error) throw error;
      if (!data.session) {
        const { error: signInError } = await db().auth.signInAnonymously();
        if (signInError) throw signInError;
      }
    })().finally(() => { authPending = undefined; });
  }
  return authPending;
}
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  await authenticate();
  const { data, error } = await db().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const codeArgs = (code: string) => ({ p_code: code.trim().toUpperCase() });
export const game = {
  create: () => rpc<{ code: string; gameId: string }>('create_room', { p_language_pack: 'be-ru' }),
  join: (code: string, name: string, avatar: string) => rpc<Membership>('join_room', { ...codeArgs(code), p_name: name, p_avatar: avatar }),
  recover: (code: string, secret: string) => rpc<Membership>('recover_player', { ...codeArgs(code), p_recovery_code: secret }),
  snapshot: (code: string) => rpc<Snapshot>('get_snapshot', codeArgs(code)),
  start: (code: string) => rpc<void>('start_game', codeArgs(code)),
  advance: (code: string, version: number) => rpc<void>('advance_game', { ...codeArgs(code), p_expected_version: version }),
  close: (code: string, id: string) => rpc<void>('close_question', { ...codeArgs(code), p_question_id: id }),
  answer: (code: string, id: string, slot: number) => rpc<{ accepted: boolean; duplicate: boolean }>('submit_answer', { ...codeArgs(code), p_question_id: id, p_slot: slot }),
  rematch: (code: string) => rpc<string>('rematch', codeArgs(code)),
  history: (code: string) => rpc<{ gameId: string; finishedAt: string; leaderboard: Result[] }[]>('get_game_history', codeArgs(code))
};

// Signals are invalidations only. RLS filters accessible rooms; periodic refresh
// also covers missed notifications and reconnects. Never overlap snapshot requests.
export function watchRoom(code: string, onSnapshot: (s: Snapshot) => void, onError: (e: unknown) => void): () => void {
  let stopped = false, running = false, dirty = false;
  let channel: ReturnType<ReturnType<typeof createClient>['channel']> | undefined;
  async function refresh() {
    if (stopped) return;
    if (running) { dirty = true; return; }
    running = true;
    try {
      const snapshot = await game.snapshot(code);
      if (!stopped) onSnapshot(snapshot);
    } catch (e) { if (!stopped) onError(e); }
    finally {
      running = false;
      if (dirty && !stopped) { dirty = false; void refresh(); }
    }
  }
  void refresh();
  void authenticate().then(() => {
    if (stopped) return;
    channel = db().channel('room-invalidation-' + code)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_signals' }, () => void refresh())
      .subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
  }).catch(e => { if (!stopped) onError(e); });
  const timer = setInterval(() => void refresh(), 3000);
  return () => {
    stopped = true;
    clearInterval(timer);
    if (channel) void db().removeChannel(channel);
  };
}
