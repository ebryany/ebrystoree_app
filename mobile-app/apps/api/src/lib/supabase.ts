import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ApiEnv } from "./env.js";

export type DbClient = SupabaseClient<any, "public", any>;

export interface SupabaseFactory {
  /** Klien anonim (untuk katalog publik saja, patuh RLS publik). */
  anon(): DbClient;
  /** Klien anonim segar per-request untuk operasi auth agar sesi tidak bocor lintas request. */
  ephemeralAnon?(): DbClient;
  /** Klien terikat JWT user (patuh RLS & auth.uid() di semua RPC PostgreSQL). */
  forUser(accessToken: string): DbClient;
  /** Klien admin opsional hanya untuk signed URL/operasi server pasca-validasi auth & ownership. */
  admin(): DbClient | null;
  /** Verifikasi token Bearer secara fail-closed ke Supabase Auth. */
  verifyToken(accessToken: string): Promise<{ id: string; email: string | null } | null>;
}

export function createSupabaseFactory(env: ApiEnv): SupabaseFactory {
  const baseOptions = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  } as const;

  let cachedAnon: DbClient | null = null;
  let cachedAdmin: DbClient | null = null;

  return {
    anon() {
      if (!cachedAnon) {
        cachedAnon = createClient(env.supabaseUrl, env.supabaseAnonKey, baseOptions);
      }
      return cachedAnon;
    },

    ephemeralAnon() {
      return createClient(env.supabaseUrl, env.supabaseAnonKey, baseOptions);
    },

    forUser(accessToken: string) {
      return createClient(env.supabaseUrl, env.supabaseAnonKey, {
        ...baseOptions,
        global: {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      });
    },

    admin() {
      if (!env.supabaseServiceRoleKey) return null;
      if (!cachedAdmin) {
        cachedAdmin = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, baseOptions);
      }
      return cachedAdmin;
    },

    async verifyToken(accessToken: string) {
      const token = accessToken.trim();
      if (!token || token.length < 20) return null;
      try {
        const client = createClient(env.supabaseUrl, env.supabaseAnonKey, baseOptions);
        const { data, error } = await client.auth.getUser(token);
        if (error || !data?.user?.id) return null;
        return {
          id: data.user.id,
          email: data.user.email ?? null,
        };
      } catch {
        return null;
      }
    },
  };
}
