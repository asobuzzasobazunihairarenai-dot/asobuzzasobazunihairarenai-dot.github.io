// Supabase Edge Function: so7-send-push
// 役割: 指定ユーザー（複数可）へ Web Push 通知を送る。タブ/ブラウザを閉じていても届く
//       （Service Worker sw.js が受け取って OS 通知を出す）。主用途はランク戦のマッチ成立
//       （レディチェック開始）で、相手を対戦へ呼び戻すこと。docs/ranked-spec.md 参照。
//
// デプロイ方法(Supabaseダッシュボード、so7-apply-action.tsと同じ運用):
//   1. 左メニュー「Edge Functions」→「Deploy a new function」
//   2. Function name: so7-send-push
//   3. このファイルの中身をまるごと貼り付けて Deploy
//   4. Secrets（Edge Functions → Settings/Secrets、または CLI）に VAPID 鍵を設定:
//        VAPID_PUBLIC_KEY  = web-push generate-vapid-keys の Public Key
//        VAPID_PRIVATE_KEY = 同 Private Key（秘密）
//        VAPID_SUBJECT     = mailto:あなたのメールアドレス
//   5. SQL Editor で supabase_setup_so7.sql を実行し so7_push_subscriptions /
//      so7_save_push_subscription を作成しておくこと。
//
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY は Supabase が自動で
// 環境変数として渡す。VAPID_* は上記の通り自分で Secrets に設定する必要がある。
//
// 濫用防止: 認証済みユーザーであっても、任意の相手へは送れない。呼び出し元と「同じ場に
// 居る相手」にだけ送れる:
//   ① 同じ so7_ranked_pending_match（レディチェック待ちのグループ）＝マッチ成立通知
//   ② 🔴【続き756】同じ対局（so7_game_seats に席がある）＝**手番が回ったことの通知**
//   ③ 🔴【続き1096】**成立しているフレンド**＝対戦のお誘い（kind:"friend_invite"）。
//      ⚠ この道だけは、**相手が自分をミュートしていたら静かに外す**（so7_friend_mutes）。
//        ミュートは「知らせ方を黙らせる」ものなので、**同じ対局の手番の通知には効かせない**
//        ——遊んでいる最中の「あなたの番です」が止まると、誰から見ても不具合に見えるため。
//      ⚠ お誘いの時は**何通送れたかを返さない**（返すと、誘った側の画面から相手が
//        ミュートしていることが読めてしまう＝バレる）。
//
// 追加(2026-09-02): 全員への「お知らせプッシュ」（ユーザー要望）。body に broadcast:true を
// 付けると、**管理者のメールアドレスでログインしている時だけ**、購読者全員へ一斉送信する
// （管理者ダッシュボードの「全員へのお知らせ」から使う）。管理者以外は 403。

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
// VAPID_SUBJECT は web-push の仕様上 "mailto:xxx" か "https://xxx" の URL でなければならない。
// ユーザーがメールアドレスだけ（例: user@example.com）を設定しても動くよう、URLでなければ
// mailto: を補って正規化する（実際にこの取り違えで "Vapid subject is not a valid URL" の
// 500 が出たため、防御的に吸収する）。
function normalizeVapidSubject(raw: string): string {
  const v = (raw ?? "").trim();
  if (!v) return "mailto:admin@example.com";
  if (v.startsWith("mailto:") || v.startsWith("http://") || v.startsWith("https://")) return v;
  return "mailto:" + v;
}
const VAPID_SUBJECT = normalizeVapidSubject(Deno.env.get("VAPID_SUBJECT") ?? "");

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  try {
    if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      return json({ ok: false, error: "vapid_not_configured" }, 500);
    }

    // 認証（呼び出し元）。
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ ok: false, error: "unauthorized" }, 401);
    const callerId = userData.user.id;

    const ADMIN_EMAILS = ["asobuzz.asobazunihairarenai@gmail.com", "shogoshogo0929@gmail.com"];
    const reqBody = await req.json();
    const targetUserIds: string[] = Array.isArray(reqBody.targetUserIds) ? reqBody.targetUserIds : [];
    const title: string = typeof reqBody.title === "string" ? reqBody.title : "7 SHADES OF S:EVEN";
    const bodyText: string = typeof reqBody.body === "string" ? reqBody.body : "";
    const url: string = typeof reqBody.url === "string" ? reqBody.url : "./";
    const tag: string = typeof reqBody.tag === "string" ? reqBody.tag : "so7-push";
    // 全員への一斉送信（管理者のみ）。それ以外は従来通り「同じレディチェックのグループ」限定。
    const broadcast = reqBody.broadcast === true;
    let subs: { endpoint: string; p256dh: string; auth_key: string }[] | null = null;
    // 【続き1096】お誘いの時は件数を返さない（ミュートが相手にバレないように）。
    let quiet = false;
    if (broadcast) {
      const email = (userData.user.email ?? "").toLowerCase();
      if (!ADMIN_EMAILS.includes(email)) return json({ ok: false, error: "not_authorized" }, 403);
      const db0 = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
      const { data, error: subErr0 } = await db0.from("so7_push_subscriptions").select("endpoint, p256dh, auth_key");
      if (subErr0) return json({ ok: false, error: "subscription_lookup_failed" }, 500);
      subs = data as typeof subs;
    }
    if (!broadcast && targetUserIds.length === 0) return json({ ok: true, sent: 0, skipped: "no_targets" });

    const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    if (!broadcast) {
      // 濫用防止: 呼び出し元と「同じ場に居る相手」だけを送信先として許可する。
      //   ① 同じ pending_match（ランク戦のレディチェック。続き198）
      //   ② 🔴【続き756】**同じ対局（so7_game_seats に席がある）** ——手番の通知で要る。
      //      これが無いと no_shared_match で落ち、「あなたの番です」が1通も届かない。
      //   ⚠ 広げるのはここまで。**任意の相手へは送れないまま**（濫用防止の筋は変えない）。
      const { data: matches } = await db
        .from("so7_ranked_pending_match")
        .select("players")
        .contains("players", [callerId]);
      const allowed = new Set<string>();
      for (const m of matches ?? []) {
        for (const p of (m.players ?? []) as string[]) allowed.add(p);
      }
      // ② 自分が席を持っている対局の、ほかの席の人。
      const { data: mySeats } = await db
        .from("so7_game_seats")
        .select("game_id")
        .eq("user_id", callerId);
      const myGameIds = [...new Set((mySeats ?? []).map((r: any) => r.game_id).filter(Boolean))];
      if (myGameIds.length > 0) {
        const { data: mates } = await db
          .from("so7_game_seats")
          .select("user_id")
          .in("game_id", myGameIds);
        for (const m of mates ?? []) if ((m as any).user_id) allowed.add((m as any).user_id);
      }
      // ③ 【続き1096】成立しているフレンド（対戦のお誘いのため）。
      const friendInvite = reqBody.kind === "friend_invite";
      if (friendInvite) {
        const { data: fr } = await db
          .from("so7_friendships")
          .select("user_a, user_b")
          .eq("status", "accepted")
          .or(`user_a.eq.${callerId},user_b.eq.${callerId}`);
        for (const row of fr ?? []) {
          const other = (row as any).user_a === callerId ? (row as any).user_b : (row as any).user_a;
          if (other) allowed.add(other);
        }
      }
      let targets = targetUserIds.filter((id) => id && id !== callerId && allowed.has(id));
      // 🔴 お誘いの時だけ、**自分を黙らせている相手を静かに外す**。
      //    so7_friend_mutes は本人しか読めないテーブルだが、ここは service role なので読める。
      //    外したことは呼び出し元に返さない（下の返事を見よ）。
      if (friendInvite && targets.length > 0) {
        const { data: mutes } = await db
          .from("so7_friend_mutes")
          .select("user_id")
          .eq("target_id", callerId)
          .in("user_id", targets);
        const mutedBy = new Set((mutes ?? []).map((r: any) => r.user_id));
        targets = targets.filter((id) => !mutedBy.has(id));
      }
      // ⚠ お誘いの時は、送れなかった理由も件数も返さない（ミュートが読めてしまうため）。
      if (targets.length === 0) {
        return json(friendInvite ? { ok: true, queued: true } : { ok: true, sent: 0, skipped: "no_shared_match" });
      }
      quiet = friendInvite;

      // 送信先の subscription を引く。
      const { data, error: subErr } = await db
        .from("so7_push_subscriptions")
        .select("endpoint, p256dh, auth_key")
        .in("user_id", targets);
      if (subErr) return json({ ok: false, error: "subscription_lookup_failed" }, 500);
      subs = data as typeof subs;
    }
    if (!subs || subs.length === 0) {
      return json(quiet ? { ok: true, queued: true } : { ok: true, sent: 0, skipped: "no_subscriptions" });
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const payload = JSON.stringify({ title, body: bodyText, url, tag });

    let sent = 0;
    const expired: string[] = [];
    for (const s of subs) {
      const subscription = {
        endpoint: s.endpoint as string,
        keys: { p256dh: s.p256dh as string, auth: s.auth_key as string },
      };
      try {
        await webpush.sendNotification(subscription, payload);
        sent++;
      } catch (err) {
        // 404/410 = 期限切れ/解除済みの subscription。掃除する。
        const code = (err as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) expired.push(s.endpoint as string);
        else console.error("push send failed", code, (err as Error)?.message);
      }
    }
    if (expired.length > 0) {
      await db.from("so7_push_subscriptions").delete().in("endpoint", expired);
    }
    return json(quiet ? { ok: true, queued: true } : { ok: true, sent, total: subs.length, cleaned: expired.length });
  } catch (err) {
    console.error("so7-send-push error", err);
    return json({ ok: false, error: (err as Error)?.message ?? "error" }, 500);
  }
});
