-- 7 SHADES OF S:EVEN オンライン対戦用スキーマ（第一弾・最小構成）
-- 既存の「7 SHADES OF S:EVEN 戦績管理システム」と同じSupabaseプロジェクトに相乗りするが、
-- テーブル名はso7_プレフィックスで完全に分離する（姉妹プロジェクトのsupabase_setup.sqlは
-- 一切変更しない）。
-- Supabaseダッシュボード > SQL Editor に貼り付けて実行してください。
--
-- 事前準備: Supabaseダッシュボード > Authentication > Providers で
-- 「Email」のマジックリンク（OTP）ログインを有効化しておくこと。

create table if not exists so7_games (
  id text primary key,
  created_at timestamptz not null default now(),
  active_players jsonb not null default '[]'::jsonb, -- 例: ["A","C"]
  turn_player text,
  turn_number int,
  round_number int,
  start_player text,
  config jsonb not null default '{}'::jsonb, -- 例: {"includeBlackWhite": false}
  status text not null default 'open', -- 'open' | 'playing' | 'finished'
  version int not null default 0
);

create table if not exists so7_game_seats (
  game_id text not null references so7_games(id) on delete cascade,
  seat text not null, -- 'A' | 'B' | 'C' | 'D'
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (game_id, seat),
  unique (game_id, user_id)
);

-- カード・駒トークン（state.jsのtokens配列の1要素=1行に相当）。card_idは
-- 「隠すべき情報」の中心なので、生テーブルへの直接アクセスは一切許可しない
-- （下のso7_game_tokens_visibleビュー経由のみで読む）。
create table if not exists so7_game_tokens (
  game_id text not null references so7_games(id) on delete cascade,
  token_id text not null,
  kind text not null, -- 'card' | 'piece'
  card_id text, -- pieceの場合はnull
  face_up boolean not null default false,
  color text, -- pieceの色
  piece_player text, -- pieceの持ち主座席
  zone text not null, -- 'cell' | 'lock' | 'hand' | 'publicDraw'
  row int,
  col int,
  side text,
  idx int,
  hand_player text, -- zone='hand'|'publicDraw'の時の座席
  reveal_source text, -- zone='publicDraw'の時のみ意味を持つ: 'manual'（手札からドラッグで
                       -- 手動配置）| 'draw'（公開ドローボタンで山から引いた）
  order_index int not null default 0, -- 重なり順（tokens配列内の並び順に相当）
  primary key (game_id, token_id)
);
create index if not exists so7_game_tokens_game_id_idx on so7_game_tokens(game_id);
-- 手札公開エリア機能の追加時、既存のso7_game_tokensテーブルには無い列のため後から追加。
-- 新規にこのSQL全体を実行する環境では上のcreate table側で既に存在するため実質no-op。
alter table so7_game_tokens add column if not exists reveal_source text;
-- マイデッキ戦F5「裏面の印」。so7_game_tokens_visibleビュー（下で t.my_deck_owner を参照）が
-- 使うため、必ずそのビュー定義より前でこの列を追加しておく（初回実行でビュー作成が失敗しないよう）。
alter table so7_game_tokens add column if not exists my_deck_owner text;

-- 各山の中身（state.jsのpilesに相当。cardsは末尾=一番上のcardId配列）。
create table if not exists so7_game_piles (
  game_id text not null references so7_games(id) on delete cascade,
  pile_name text not null, -- 'deck' | 'eternal' | 'first' | 'discard'
  cards jsonb not null default '[]'::jsonb,
  primary key (game_id, pile_name)
);

-- RLS有効化。so7_game_tokens/so7_game_pilesは生テーブルへのSELECT/INSERT/UPDATE/DELETEを
-- anon/authenticatedどちらにも一切許可しない（ポリシーを1つも作らない＝拒否がデフォルト）。
-- 読み書きはso7-apply-action Edge Function（サービスロールキー使用、RLSをバイパス）経由のみ。
alter table so7_games enable row level security;
alter table so7_game_seats enable row level security;
alter table so7_game_tokens enable row level security;
alter table so7_game_piles enable row level security;

-- so7_games・so7_game_seatsは秘密情報を含まないため、authenticatedに直接
-- SELECT/INSERTを許可する（部屋の作成・座席選択用）。
-- create policyはcreate tableと違いif not existsが無いため、このSQL全体を再実行しても
-- 安全なように、必ずdrop policy if existsを直前に置いてから作り直す。
drop policy if exists "so7_games_select" on so7_games;
create policy "so7_games_select" on so7_games for select to authenticated using (true);
drop policy if exists "so7_games_insert" on so7_games;
create policy "so7_games_insert" on so7_games for insert to authenticated with check (true);

drop policy if exists "so7_game_seats_select" on so7_game_seats;
create policy "so7_game_seats_select" on so7_game_seats for select to authenticated using (true);
drop policy if exists "so7_game_seats_insert" on so7_game_seats;
create policy "so7_game_seats_insert" on so7_game_seats for insert to authenticated
  with check (user_id = auth.uid());

-- カードの中身(card_id)をマスクするビュー。
-- ビューはデフォルト(security_invoker指定なし=ビュー所有者権限で実行)のままにする。
-- security_invoker=trueにすると呼び出し元のRLS(＝生テーブルへの直接アクセス拒否)が
-- そのまま適用され、ビュー自体も弾かれてしまうため（Supabase SQL Editorで作成した
-- ビューの所有者はRLSをバイパスできる権限を持つロールになるので、この方式が成立する）。
-- auth.uid()はリクエストのJWTから読むだけの関数なので、ビューの実行権限には左右されない。
--
-- マスク条件は2つの独立したルール:
--   ・zone='hand': 持ち主(そのseatのuser_id)以外には常にcard_idを隠す(face_upは無視。
--     手札の表裏はローカル版main.jsの「自分がAかどうか」という前提のハードコードで、
--     実際のオンライン対戦では意味を持たないため)
--   ・zone in ('cell','lock'): face_upの値だけで判定(表向きなら誰でも見える共有情報)
--
-- 続き65: 「ERROR: 42P16: cannot drop columns from view」の修正。以前はここに
-- create or replace viewの最初の定義（reveal_sourceまでの列）を置き、後方
-- （このファイルの最後の方）でarrival_suppressedを追加した再定義を置いていた。
-- create or replace functionと違い、create or replace viewは「今まさにDBに存在する
-- ビューより列が少ない」定義を許さない（列を減らす＝dropとみなされエラーになる）ため、
-- 既にarrival_suppressedまで反映済みのDBに対してファイル全体を再実行すると、
-- このファイル前半にある「reveal_sourceまでしかない」古い定義が先に実行されて
-- エラーになっていた（ユーザー報告で発覚）。create or replace functionのような
-- 「後の定義だけが有効、前の定義は無害な上書き」という前提が views には
-- 通用しないため、以後は同じビューを複数回再定義せず、実際の定義（reveal_source・
-- arrival_suppressedを含む最新の列一式）はこのファイル末尾の1箇所にまとめてある。
--
-- 各山の中身をマスクするビュー。deck/eternal/firstは枚数のみ返し、discardは中身そのまま
-- （捨て場はルール通り「表向きに積む」場所のため、これは公開情報）。
create or replace view so7_game_piles_visible as
select
  p.game_id,
  p.pile_name,
  jsonb_array_length(p.cards) as card_count,
  case when p.pile_name = 'discard' then p.cards else null end as cards
from so7_game_piles p
where exists (
  select 1 from so7_game_seats s where s.game_id = p.game_id and s.user_id = auth.uid()
);
grant select on so7_game_piles_visible to authenticated;

-- アクション適用（so7-apply-action Edge Function）が使う、原子的な書き込み用RPC。
-- Edge Function側でゲームロジック(reduce相当)をTypeScriptで計算した「結果」を
-- ここに渡すだけにし、実際の書き込み（トークン全入れ替え・山の更新・games行の更新）は
-- 1つのトランザクション内で行う。p_expected_versionが現在のso7_games.versionと
-- 一致しない場合（＝この関数の呼び出しの間に誰か他の人の操作が先に反映されていた場合）は
-- エラーにする、という楽観的並行制御。同じゲーム行に対する呼び出しは"for update"で
-- 直列化される。
create or replace function so7_apply_and_commit(
  p_game_id text,
  p_expected_version int,
  p_games_patch jsonb,
  p_tokens jsonb,
  p_piles jsonb
) returns void
language plpgsql
security definer
as $$
declare
  v_current_version int;
begin
  select version into v_current_version from so7_games where id = p_game_id for update;
  if v_current_version is null then
    raise exception 'game_not_found';
  end if;
  if v_current_version <> p_expected_version then
    raise exception 'version_conflict';
  end if;

  delete from so7_game_tokens where game_id = p_game_id;
  insert into so7_game_tokens (
    game_id, token_id, kind, card_id, face_up, color, piece_player,
    zone, row, col, side, idx, hand_player, reveal_source, order_index
  )
  select
    p_game_id,
    t->>'token_id',
    t->>'kind',
    t->>'card_id',
    coalesce((t->>'face_up')::boolean, false),
    t->>'color',
    t->>'piece_player',
    t->>'zone',
    (t->>'row')::int,
    (t->>'col')::int,
    t->>'side',
    (t->>'idx')::int,
    t->>'hand_player',
    t->>'reveal_source',
    coalesce((t->>'order_index')::int, 0)
  from jsonb_array_elements(p_tokens) as t;

  delete from so7_game_piles where game_id = p_game_id;
  insert into so7_game_piles (game_id, pile_name, cards)
  select p_game_id, p->>'pile_name', p->'cards'
  from jsonb_array_elements(p_piles) as p;

  update so7_games set
    active_players = coalesce(p_games_patch->'active_players', active_players),
    turn_player = coalesce(p_games_patch->>'turn_player', turn_player),
    turn_number = coalesce((p_games_patch->>'turn_number')::int, turn_number),
    round_number = coalesce((p_games_patch->>'round_number')::int, round_number),
    start_player = coalesce(p_games_patch->>'start_player', start_player),
    status = coalesce(p_games_patch->>'status', status),
    version = version + 1
  where id = p_game_id;
end;
$$;

-- Realtime: so7_gamesは秘密情報を含まないため、任意でpostgres_changesに載せてよい
-- （手番・ラウンド数の即時反映用、必須ではない）。so7_game_tokens/so7_game_pilesは
-- 生テーブルへの直接SELECTを拒否しているため、postgres_changesを購読しても誰にも
-- 配信されない（RLSに従うため）。そちらはso7-apply-action Edge Functionからの
-- Broadcastメッセージ（"state_changed"の合図のみ、データ自体は載せない）で代替する。
-- alter publication ... add tableにはif not exists相当の構文が無いため、既にpublicationの
-- メンバーかどうかをpg_publication_tablesで確認してから追加する（このSQL全体の再実行を
-- 安全にするため）。
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'so7_games'
  ) then
    alter publication supabase_realtime add table so7_games;
  end if;
end $$;

-- 追加機能: 部屋への参加時に座席(A/B/C/D)を選ばせず、「ゲームを開始する」ボタンを押した
-- 瞬間にso7-apply-action Edge Function側で参加者へランダムに座席を割り振るようにする。
-- 以前はseatがnot null・(game_id, seat)が主キーだったが、参加した時点ではまだ座席が
-- 決まらないため、seatをnull許容にし、主キーを(game_id, user_id)に変更する。
-- （game_id, seat）の一意性はseatが決まった後だけ効けばよいので、部分一意インデックスに
-- 置き換える。
alter table so7_game_seats drop constraint if exists so7_game_seats_pkey;
alter table so7_game_seats alter column seat drop not null;
alter table so7_game_seats add constraint so7_game_seats_pkey primary key (game_id, user_id);
create unique index if not exists so7_game_seats_seat_unique_idx
  on so7_game_seats (game_id, seat) where seat is not null;

-- 追加機能: プレイヤー名・アバター・駒スキンの選択を同期する。これらは隠すべき情報では
-- ないため、so7-apply-action Edge Functionを経由させず、joinRoom()と同じ「クライアントから
-- 直接テーブルへ書き込む」パターンを踏襲する。SELECTは既存のso7_game_seats_select
-- （using (true)、他人の行も読める）のままでよいが、UPDATEは今まで一切許可していなかった
-- ため、自分の行(user_id = auth.uid())に限定した新しいポリシーを追加する。
alter table so7_game_seats
  add column if not exists display_name text,
  add column if not exists avatar text,
  add column if not exists piece_skin_index int not null default 0;

drop policy if exists "so7_game_seats_update" on so7_game_seats;
create policy "so7_game_seats_update" on so7_game_seats for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 追加機能: 名前・アバター・駒スキンをユーザーごとに永続化する（ゲームをまたいで覚えておく）。
-- so7_game_seatsはゲームごとの行のため、新しいゲームに参加するたびに白紙に戻ってしまって
-- いた。user_idだけをキーにしたこのテーブルにも同時に書き込み（online.jsのupdateMyIdentity
-- 参照）、部屋に参加する瞬間(joinRoom)にここから読み出して初期値として使う。
create table if not exists so7_user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar text,
  piece_skin_index int not null default 0,
  updated_at timestamptz not null default now()
);
alter table so7_user_profiles enable row level security;
drop policy if exists "so7_user_profiles_select" on so7_user_profiles;
create policy "so7_user_profiles_select" on so7_user_profiles for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "so7_user_profiles_insert" on so7_user_profiles;
create policy "so7_user_profiles_insert" on so7_user_profiles for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "so7_user_profiles_update" on so7_user_profiles;
create policy "so7_user_profiles_update" on so7_user_profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 追加機能: 部屋名・パスワード・部屋一覧。部屋コードのコピペをやめ、部屋名を付けて一覧から
-- クリックで参加できるようにする（online.js/online-ui.js参照）。

-- 部屋名。既存のso7_games_selectがusing(true)のままなので、この列自体は特に秘匿する
-- 必要が無い（fetchAndHydrate()の既存select("*")がそのまま拾ってくれる）。
alter table so7_games add column if not exists name text not null default 'セブンの部屋';

-- パスワードのハッシュは、so7_gamesとは別の完全に独立したテーブルに置く。RLSは有効化する
-- が、authenticatedロールへのポリシーを一切付与しない（デフォルト拒否）。これにより
-- クライアント側のどんな実装ミス（select("*")等）があってもハッシュへは物理的に到達
-- できない。アクセスは全て下のSECURITY DEFINER関数経由のみに限定する。
create extension if not exists pgcrypto;
create table if not exists so7_game_passwords (
  game_id text primary key references so7_games(id) on delete cascade,
  password_hash text not null
);
alter table so7_game_passwords enable row level security;

-- 部屋の作成（部屋idの生成もSQL側で行い、クライアント入力を主キーとして信頼しない）。
-- 引数を1つ増やした（p_ranked＝合言葉フレンドランク戦）ため、既存の2引数版を先にdropしてから
-- 作り直す。両方残すと so7_create_room(text,text) 呼び出しがどちらのオーバーロードにも当たり
-- ambiguous になるため（p_rankedにデフォルトがある）。再実行安全（存在しなければ何もしない）。
drop function if exists so7_create_room(text, text);
create or replace function so7_create_room(room_name text default null, room_password text default null, p_ranked boolean default false)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  new_id text;
  alphabet text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  base_name text;
  final_name text;
  suffix text;
  n int;
begin
  loop
    new_id := '';
    for i in 1..6 loop
      new_id := new_id || substr(alphabet, floor(random() * 36)::int + 1, 1);
    end loop;
    exit when not exists (select 1 from so7_games where id = new_id);
  end loop;

  -- 部屋名の文字数上限（クライアント側のmaxlengthと同じ20文字）。devtools/curlから直接
  -- 呼ばれた場合の保険として、サーバー側でも切り詰めておく。
  base_name := coalesce(nullif(left(trim(room_name), 20), ''), 'セブンの部屋');

  -- ユーザー要望「すでに同名の部屋が存在する場合は自動で末尾に-2などの数字がつくように
  -- したい」への対応。既存の（掃除しきれていない過去の部屋も含む）so7_games.nameと
  -- 完全一致する間は、-2, -3, ...と末尾に付けて空くまで試す。20文字上限に収まるよう、
  -- 付番する場合はその分だけ元の名前を切り詰める。
  final_name := base_name;
  n := 1;
  while exists (select 1 from so7_games where name = final_name) loop
    n := n + 1;
    suffix := '-' || n;
    final_name := left(base_name, greatest(1, 20 - length(suffix))) || suffix;
  end loop;

  -- p_ranked＝合言葉フレンドランク戦（結果がレートに反映される私的なランク戦）。is_ranked を
  -- 立てておくと、クライアント側で自動処理が強制ON（#159のrender末尾ガード）になり、
  -- so7_ranked_report_result（is_rankedゲートあり）が対局終了時にレートを反映する。
  -- so7_games_list は not is_ranked で公開ロビーから除外するため、ランク部屋は一覧に出ない
  -- （＝部屋コードを相手に共有して参加する私的な部屋になる）。
  insert into so7_games (id, name, is_ranked) values (new_id, final_name, coalesce(p_ranked, false));
  if room_password is not null and room_password <> '' then
    insert into so7_game_passwords (game_id, password_hash) values (new_id, crypt(room_password, gen_salt('bf')));
  end if;
  return new_id;
end;
$$;
revoke execute on function so7_create_room(text, text, boolean) from public;
grant execute on function so7_create_room(text, text, boolean) to authenticated;

-- ペット選択（駒に追従する飾りペット）も座席ロスターで同期し、相手の画面にも反映する。
-- ユーザー報告「オンラインで自分以外のペットがみんなひよこ／相手がペットを変えても私の画面
-- では変わらない」の原因は、この列がDBに無く同期できていなかったこと（クライアントは
-- 列が無い環境向けにpet_index無しで取り直すフォールバックを持つが、その場合ペットは同期
-- されない）。未設定はnull（＝相手には既定の「なし/非表示」扱い）。piece_skin_indexと違い
-- 0はひよこを意味するため、not null default 0にすると全員ひよこに見えてしまう。よってnullable。
-- この関数(so7_join_room)がpet_indexを参照するため、関数定義より前に列を用意しておく。
alter table so7_game_seats add column if not exists pet_index int;
alter table so7_user_profiles add column if not exists pet_index int;

-- 部屋への参加。パスワード照合と座席行の作成をサーバー側で1つのSECURITY DEFINER関数に
-- まとめることで、クライアントがパスワードチェックを迂回してso7_game_seatsへ直接insert
-- してしまう経路を塞ぐ（当初案の穴。so7_game_seats_insertポリシー自体はuser_id=auth.uid()
-- のみのチェックで、パスワードの有無を関知できないため）。あわせて、既存のjoinRoom()が
-- クライアント側で行っていた「so7_user_profilesから前回の設定を読んで初期値にする」処理も
-- ここに統合する。
create or replace function so7_join_room(p_game_id text, p_password_attempt text default null)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  stored_hash text;
  profile record;
begin
  -- 既にこの部屋に自分の座席がある場合（対局中に誤って「この部屋を離れる」を押した後の
  -- 再参加や、ブラウザを閉じて放置した後に再度アクセスした場合等）は、パスワードの再照合も
  -- プロフィールの再コピーもせず、そのまま成功扱いにする——元の座席・色をそのまま引き継いで
  -- 途中から再開できるようにするため（so7_leave_room側で対局中は座席を削除しないように
  -- なったことと対になる変更）。
  if exists (select 1 from so7_game_seats where game_id = p_game_id and user_id = auth.uid()) then
    return;
  end if;

  select password_hash into stored_hash from so7_game_passwords where game_id = p_game_id;
  if stored_hash is not null then
    if p_password_attempt is null or crypt(p_password_attempt, stored_hash) <> stored_hash then
      raise exception 'invalid_password';
    end if;
  end if;

  select display_name, avatar, piece_skin_index, pet_index into profile
  from so7_user_profiles where user_id = auth.uid();

  insert into so7_game_seats (game_id, user_id, display_name, avatar, piece_skin_index, pet_index)
  values (p_game_id, auth.uid(), profile.display_name, profile.avatar, coalesce(profile.piece_skin_index, 0), profile.pet_index);
end;
$$;
revoke execute on function so7_join_room(text, text) from public;
grant execute on function so7_join_room(text, text) to authenticated;

-- 部屋一覧（開いている部屋のみ）。has_passwordは真偽値のみを公開し、ハッシュ自体は
-- 決して含めない。既存のso7_game_tokens_visible等と同じ「security_invokerを付けない」
-- パターンで、so7_game_passwords（authenticatedへのポリシー無し）をビュー所有者権限で
-- 参照できるようにする。
-- 🔴【続き739】`create or replace view` は**列を減らせない**（cannot drop columns from view）。
--   このビューはファイル内で何度か定義し直しているので、**毎回 drop してから作る**。
--   ビューはデータを持たない別名なので、落として作り直して安全（権限は下で付け直す）。
drop view if exists so7_games_list;
create or replace view so7_games_list as
select
  g.id, g.name, g.status, g.created_at,
  (p.game_id is not null) as has_password,
  (select count(*) from so7_game_seats s where s.game_id = g.id) as member_count
from so7_games g
left join so7_game_passwords p on p.game_id = g.id
where g.status = 'open';
grant select on so7_games_list to authenticated;

-- 部屋名の改名。行レベルのRLS（参加者本人のみ）に加えて列レベルのGRANTでname列だけに
-- 更新可能範囲を絞る——RLSポリシーだけでは行全体が対象になってしまい、status/turn_player/
-- version等（本来so7-apply-action Edge Function経由でしか変更してはいけない列）まで誰でも
-- 書き換え可能になってしまう。RLSと列GRANTを両方満たさないと更新できない。
drop policy if exists "so7_games_update_name" on so7_games;
create policy "so7_games_update_name" on so7_games for update to authenticated
  using (exists (select 1 from so7_game_seats s where s.game_id = so7_games.id and s.user_id = auth.uid()))
  with check (exists (select 1 from so7_game_seats s where s.game_id = so7_games.id and s.user_id = auth.uid()));
grant update (name) on so7_games to authenticated;

-- 追加機能: 部屋を離れたら（明示的な「この部屋を離れる」、またはブラウザを閉じて放置）
-- 誰もいなくなった部屋を自動的に削除する。so7_game_seatsにso7_game_seats_delete相当の
-- ポリシーを新設する代わりに、座席の削除と「空になったら部屋ごと削除」を1つの
-- SECURITY DEFINER関数にまとめる——so7_create_room/so7_join_roomと同じ理由（自分の座席を
-- 削除した直後は「自分がこの部屋の参加者である」という条件のRLSがもう成立しなくなるため、
-- 通常のRLSポリシーだけでは「空になった部屋を削除する」権限を素直に表現しづらい）。
-- 引数が増えた（p_force追加）ため旧 (text) は drop してから (text, boolean default) を作る
-- （1引数呼び出しがambiguousにならないように）。既存の leaveGame() の1引数RPC呼び出しは
-- p_force のデフォルト(false)で従来通り動く。
drop function if exists so7_leave_room(text);
create or replace function so7_leave_room(p_game_id text, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  game_status text;
begin
  select status into game_status from so7_games where id = p_game_id;
  -- 対局中（ロビー=open以外）の部屋では座席を削除しない。誤って「この部屋を離れる」を
  -- 押しても、同じアカウントで再度参加すれば元の座席・色のまま途中から再開できるように
  -- するため（＝ブラウザを閉じて放置した場合と同じ扱いに統一する）。座席の掃除は
  -- so7_cleanup_stale_rooms()の「対局中は全座席が24時間動きが無い場合のみ削除」という
  -- 既存ルールにそのまま任せる。ロビー（開始前）の部屋は今まで通り即座に座席を削除し、
  -- 誰もいなくなれば部屋ごと削除する。
  -- ただし p_force=true（スモークテストの後始末等）の時は、対局中でも座席を削除する
  -- （＝進行中の対局リストに残り続けないよう強制的に抜ける）。
  if not p_force and game_status is not null and game_status <> 'open' then
    return;
  end if;
  delete from so7_game_seats where game_id = p_game_id and user_id = auth.uid();
  if not exists (select 1 from so7_game_seats where game_id = p_game_id) then
    delete from so7_games where id = p_game_id;
  end if;
end;
$$;
revoke execute on function so7_leave_room(text, boolean) from public;
grant execute on function so7_leave_room(text, boolean) to authenticated;

-- 「ブラウザを閉じて放置」を検知するため、参加中のクライアントが一定間隔で自分の座席の
-- last_seenを更新し続ける（online.jsのハートビート。ロビーでも対局中でも、部屋を離れる
-- まで止めない）。更新が一定時間途絶えた座席＝閉じられたまま放置されたとみなし、部屋一覧を
-- 開くたび（listOpenRooms()）に掃除する。定期実行cronジョブ等の追加インフラを必要としない
-- 「次に誰かが一覧を見た時に掃除される」方式（即座の削除ではない点に注意）。
-- ロビー（status='open'）と対局中（status<>'open'）でしきい値・掃除の粒度を変えている:
--   ・ロビー: 90秒。まだ誰も遊んでいないので、1人だけ抜けても他の待機者には実害が無いため、
--     個々の座席を単独で削除してよい。
--   ・対局中: 24時間。対局中は1人が一時的に接続が切れただけで他のプレイヤーを巻き込むわけには
--     いかないため、個々の座席は絶対に削除しない。「全員が同時に24時間以上応答が無い」＝
--     本当に全員が離脱したと判断できる場合だけ、対局（部屋）ごと削除する（長考・離席との
--     誤判定を避けるため、ロビーよりずっと長い猶予を取る）。
alter table so7_game_seats add column if not exists last_seen timestamptz not null default now();

create or replace function so7_cleanup_stale_rooms()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  -- ロビー: 個々の座席を掃除し、結果空になった部屋を削除する。
  delete from so7_game_seats s
  using so7_games g
  where s.game_id = g.id and g.status = 'open' and s.last_seen < now() - interval '90 seconds';

  delete from so7_games g
  where g.status = 'open' and not exists (select 1 from so7_game_seats s where s.game_id = g.id);

  -- 対局中: 個々の座席は触らず、全員のlast_seenが一定時間以上更新されていない（＝座席が
  -- 無い、または全座席とも更新が無い）部屋だけ、まるごと削除する（座席・パスワード・
  -- カード・山札はso7_gamesへのon delete cascadeで一緒に消える）。
  -- ユーザー要望2026-08-14「全員が途中退出したら部屋を消す」。猶予を24時間→30分に短縮。
  -- 30分は、スマホの画面ロック/バックグラウンドでハートビート(setInterval, 25秒間隔)が
  -- 止まる・電波瞬断などの一時的な離席で誤って消さないための余裕（「ちょっと席外し」は耐え、
  -- 本当に放棄された部屋だけ消える）。※万一この削除中に裏に回していたクライアントが戻った
  -- 場合は、online.js側のガード（対局が消えていたら「この対局は終了しました」でタイトルへ）が拾う。
  delete from so7_games g
  where g.status <> 'open'
    and not exists (
      select 1 from so7_game_seats s
      where s.game_id = g.id and s.last_seen >= now() - interval '30 minutes'
    );
end;
$$;

-- ユーザー要望「ゲーム終了時に『もう一度遊ぶ』ボタンを追加。一緒に遊んだメンバー全員が
-- 『もう一度遊ぶ』を押すか、部屋から抜ける（ブラウザを閉じる）のどちらかを終えた時点で
-- ゲームが再開する」への対応。「まだこの部屋にいる（last_seenが新しい）のに、まだ
-- 押していない」座席が1つも無くなった時点で、誰かのクライアントがstartGame()
-- （＝BOOTSTRAP_GAMEの再実行、そのタイミングでso7_game_seatsに残っている座席だけで
-- 座席を割り振り直す仕組みが既にある）を呼ぶ。src/online.jsのcheckRematchReadiness/
-- setRematchReady参照。BOOTSTRAP_GAME実行時にso-apply-action.ts側でfalseへ戻すため、
-- 次の対局でまた素の状態から使える。
alter table so7_game_seats add column if not exists rematch_ready boolean not null default false;
revoke execute on function so7_cleanup_stale_rooms() from public;
grant execute on function so7_cleanup_stale_rooms() to authenticated;

-- 追加機能: 部屋の改名は作成時（so7_create_room）のみとし、作成後は誰も変更できないように
-- する。以前追加した「参加者なら誰でも改名できる」ポリシー・列GRANTを取り消す
-- （UIを消すだけだとdevtools/curlから直接updateできてしまうため、サーバー側で構造的に
-- 不可能にする）。
drop policy if exists "so7_games_update_name" on so7_games;
revoke update (name) on so7_games from authenticated;

-- 追加機能: オプションの「基本設定」（ロックエリアバー表示・ロックエリア色表示・効果音の
-- 音量・アニメーション削減3項目・モーダル表示時間3項目）とショートカットキーも、
-- so7_user_profiles（名前・アバター・駒スキンと同じ、ユーザーごとに1行の永続プロフィール）
-- に含めてアカウントに紐づける。online.jsのloadMyPreferences()/saveMyPreference()参照。
alter table so7_user_profiles
  add column if not exists lock_area_bar_visible boolean not null default true,
  add column if not exists lock_color_visible boolean not null default true,
  add column if not exists sound_volume numeric not null default 0.8,
  add column if not exists flight_animation_disabled boolean not null default false,
  add column if not exists arrival_effect_disabled boolean not null default false,
  add column if not exists continuous_glow_disabled boolean not null default false,
  add column if not exists gate_invasion_modal_duration numeric not null default 3.5,
  add column if not exists card_arrival_modal_duration numeric not null default 5,
  add column if not exists hand_pickup_toast_duration numeric not null default 5,
  add column if not exists shortcuts jsonb not null default '{}'::jsonb,
  -- 「ロック前・手札使用前の確認モーダル」を表示するか（action-confirm-prefs.js）。
  -- 既定は表示する(true)。モーダルの「今後表示しない」やオプションの基本設定から切り替え、
  -- アカウントに紐づけて別端末でも共有する。
  add column if not exists action_confirm_enabled boolean not null default true;

-- 追加機能: ターンタイマー（ロープ・砂時計・優先権）のオンライン同期。隠す必要の無い
-- 公開情報（誰の優先権か・残り砂時計数は全員に見えるべき情報）のため、so7-apply-action
-- Edge Functionを経由させず、updateMyIdentity()と同じ「クライアントから直接テーブルへ
-- 書き込む」パターンを踏襲する（src/online.jsのupdatePriorityState参照）。
alter table so7_games
  add column if not exists priority_player text,
  add column if not exists priority_deadline bigint,
  add column if not exists priority_phase text,
  add column if not exists hourglass_stock jsonb not null default '{}'::jsonb;

-- priority_player/priority_deadline/priority_phaseは最後に書いた人が勝つ素朴な上書きで
-- よい（優先権譲渡ボタン自体が「誰でも押せる自己申告制」のため）。so7_games_update_name
-- （改名機能、後に取り消し済み）と同じ「行レベルRLS（参加者本人）＋列レベルGRANT」の
-- 組み合わせ——RLSポリシーだけでは行全体が対象になってしまい、status/turn_player/version等
-- （本来so7-apply-action Edge Function経由でしか変更してはいけない列）まで誰でも
-- 書き換え可能になってしまうため、列GRANTで更新可能範囲をこの3列だけに絞る。
drop policy if exists "so7_games_update_priority" on so7_games;
create policy "so7_games_update_priority" on so7_games for update to authenticated
  using (exists (select 1 from so7_game_seats s where s.game_id = so7_games.id and s.user_id = auth.uid()))
  with check (exists (select 1 from so7_game_seats s where s.game_id = so7_games.id and s.user_id = auth.uid()));
grant update (priority_player, priority_deadline, priority_phase) on so7_games to authenticated;

-- hourglass_stockは座席ごとの差分マージが必要（他座席の値を巻き込んで上書きしないため）。
-- PostgRESTのUPDATEはSQL式（col = col || $delta）を送れないため専用のSECURITY DEFINER
-- 関数にし、hourglass_stock列自体への直接GRANTは行わない（この関数経由でしか変更できない
-- ようにし、誤った全置換の経路をDBの権限レベルで塞ぐ）。1つのUPDATE文の中で
-- hourglass_stock || p_deltaを評価するため、Postgresの行ロックにより複数クライアントからの
-- 同時マージも安全（読み取ってから書き込むのではなく、1文で完結するため競合状態が生じない）。
create or replace function so7_merge_hourglass_stock(p_game_id text, p_delta jsonb)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not exists (select 1 from so7_game_seats where game_id = p_game_id and user_id = auth.uid()) then
    raise exception 'not_seated';
  end if;
  update so7_games set hourglass_stock = coalesce(hourglass_stock, '{}'::jsonb) || p_delta where id = p_game_id;
end;
$$;
revoke execute on function so7_merge_hourglass_stock(text, jsonb) from public;
grant execute on function so7_merge_hourglass_stock(text, jsonb) to authenticated;

-- ターンタイマー設定（基本時間・延長時間・初期/最大砂時計数・補充ターン数・有効/無効）を
-- 対局全体で共通の値に固定する（プレイヤーごとに異なると不公平になるため）。
-- includeBlackWhiteと同じく、BOOTSTRAP_GAME実行時に部屋作成者（開始ボタンを押した本人）の
-- その時点のローカル設定を1回だけ書き込み、以後は対局中変更しない。これは既存の
-- so7_apply_and_commit（BOOTSTRAP_GAME自身が経由する通常のゲーム操作パイプライン）の
-- gamesPatchに乗せるため、SET句に1行追加するだけでよい（so7-apply-action.ts参照）。
alter table so7_games add column if not exists timer_config jsonb;

-- 最後のロック承認（ユーザー要望「勝利になる最後のロックは他プレイヤー全員の承認が必要」）。
-- 隠す必要の無い公開情報（誰が最後のロックを試みているか・誰の承認待ちか）のため、
-- 優先権(priority_player等)と違って専用の直接書き込み経路は不要——通常のso7_apply_and_commit
-- （REQUEST_FINAL_LOCK/RESPOND_FINAL_LOCKもso7-apply-action.ts経由のこのパイプラインに乗る）
-- のSET句に1行追加するだけでよい。timer_configと同じパターンで、so7-apply-action.ts側は
-- REQUEST_FINAL_LOCK/RESPOND_FINAL_LOCKの時だけこのキーをgamesPatchに含める（保留が
-- 解消された時はnullを明示的に含める）。それ以外のアクションではキー自体を含めないため、
-- coalesce()が正しく「現在値を維持」する。
alter table so7_games add column if not exists pending_final_lock jsonb;

-- 接触の承認待ち（ユーザー要望「接触を無効にする効果のカードが存在するので、接触される
-- プレイヤーには承認/拒否モーダルを出す」）。pending_final_lockと全く同じパターン
-- （REQUEST_CONTACT/RESPOND_CONTACTの時だけso7-apply-action.ts側がgamesPatchにこのキーを
-- 含める。保留が解消された時はnullを明示的に含める）。
alter table so7_games add column if not exists pending_contact jsonb;

create or replace function so7_apply_and_commit(
  p_game_id text,
  p_expected_version int,
  p_games_patch jsonb,
  p_tokens jsonb,
  p_piles jsonb
) returns void
language plpgsql
security definer
as $$
declare
  v_current_version int;
begin
  select version into v_current_version from so7_games where id = p_game_id for update;
  if v_current_version is null then
    raise exception 'game_not_found';
  end if;
  if v_current_version <> p_expected_version then
    raise exception 'version_conflict';
  end if;

  delete from so7_game_tokens where game_id = p_game_id;
  insert into so7_game_tokens (
    game_id, token_id, kind, card_id, face_up, color, piece_player,
    zone, row, col, side, idx, hand_player, reveal_source, order_index
  )
  select
    p_game_id,
    t->>'token_id',
    t->>'kind',
    t->>'card_id',
    coalesce((t->>'face_up')::boolean, false),
    t->>'color',
    t->>'piece_player',
    t->>'zone',
    (t->>'row')::int,
    (t->>'col')::int,
    t->>'side',
    (t->>'idx')::int,
    t->>'hand_player',
    t->>'reveal_source',
    coalesce((t->>'order_index')::int, 0)
  from jsonb_array_elements(p_tokens) as t;

  delete from so7_game_piles where game_id = p_game_id;
  insert into so7_game_piles (game_id, pile_name, cards)
  select p_game_id, p->>'pile_name', p->'cards'
  from jsonb_array_elements(p_piles) as p;

  update so7_games set
    active_players = coalesce(p_games_patch->'active_players', active_players),
    turn_player = coalesce(p_games_patch->>'turn_player', turn_player),
    turn_number = coalesce((p_games_patch->>'turn_number')::int, turn_number),
    round_number = coalesce((p_games_patch->>'round_number')::int, round_number),
    start_player = coalesce(p_games_patch->>'start_player', start_player),
    status = coalesce(p_games_patch->>'status', status),
    timer_config = coalesce(p_games_patch->'timer_config', timer_config),
    pending_final_lock = coalesce(p_games_patch->'pending_final_lock', pending_final_lock),
    pending_contact = coalesce(p_games_patch->'pending_contact', pending_contact),
    version = version + 1
  where id = p_game_id;
end;
$$;

-- 追加機能: プレイマット・カード裏面・背景画像の選択も、名前/アバター/駒スキンや基本設定と
-- 同じso7_user_profiles（ユーザーごとに1行の永続プロフィール）に含めてアカウントに紐づける
-- （ユーザー要望「まだアカウントに紐づいていないので紐づけてほしい」）。これらは他プレイヤーの
-- 画面には反映されない自分だけの見た目設定（card-back-skins.js冒頭のコメント参照）のため、
-- so7_game_seats側への書き込みは不要——online.jsのloadMyPreferences()/saveMyPreference()と
-- 同じ経路にそのまま乗せるだけでよい。
alter table so7_user_profiles
  add column if not exists playmat_id text,
  add column if not exists card_back_set_index int not null default 0,
  add column if not exists background_id text;

-- 追加機能: オプション「基本設定」にオープニングBGMの音量スライダーを追加した
-- （options-menu.jsのbuildBgmVolumeRow()参照）。既存のsound_volume（効果音マスター音量）と
-- 同じ列レベルの仕組みで、0〜100のパーセント値をそのまま保存する。
alter table so7_user_profiles
  add column if not exists sound_volume_opening_bgm numeric not null default 80;

-- 追加機能: アップロードしたアバター画像を、アバター選択一覧に自分専用の選択肢として
-- 出し続けられるようにする（ユーザー要望「アバター画像をアップロードしたらアバター変更
-- 時に一覧に出るようにしてほしい。もちろん他のプレイヤーの一覧には出ない」）。
-- so7_user_profilesは既にuser_id=auth.uid()のみが読み書きできるRLSになっているため、
-- この列も自然に「本人にしか見えない」設定になる（他プレイヤーの一覧には出ない、という
-- 要望をこの列単体で満たせる）。実際に選んだ現在のアバター（avatar列、他プレイヤーにも
-- 見える）とは別に、アップロードした画像そのもののURLだけをここに保存しておき、
-- 一覧を開くたびに読み出して選択肢の1つとして出す（src/online.jsのuploadAvatarImage/
-- fetchMyCustomAvatarUrl参照）。
alter table so7_user_profiles
  add column if not exists custom_avatar_url text;

-- 追加機能: ゲーム内通貨（ユーザー要望「対局終了毎に一定額稼げる仮想通貨を実装し、駒
-- スキンやアバター、カード裏面、プレイマット背景を購入できるようにしたい。将来的には
-- 課金も検討」）。
--
-- 残高(so7_user_currency)はso7_game_passwordsと同じ「RLSは有効化するが、authenticated
-- ロールへのUPDATE/INSERTポリシーを一切付与しない（デフォルト拒否）」パターンにする。
-- SELECTだけ本人に許可し、増減は必ず下のSECURITY DEFINER関数（so7_award_match_currency/
-- so7_purchase_item）経由に限定する——so7_user_profilesの他の列のように直接update()を
-- 許可すると、クライアントから残高を好きな値に書き換えられてしまうため（見た目の設定
-- （名前・アバター等）と違い、通貨は不正操作を防ぐ必要がある）。
create table if not exists so7_user_currency (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance int not null default 0,
  updated_at timestamptz not null default now()
);
alter table so7_user_currency enable row level security;
drop policy if exists "so7_user_currency_select" on so7_user_currency;
create policy "so7_user_currency_select" on so7_user_currency for select to authenticated
  using (user_id = auth.uid());

-- 購入済みの駒スキン/カード裏面/プレイマット/背景等（item_keyで種類を問わず一意に識別、
-- 例: "piece-skin:3"・"playmat:red-aged"）。残高と同じ理由で直接のINSERT/DELETEは許可せず、
-- so7_purchase_item経由のみとする。
create table if not exists so7_user_unlocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_key text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, item_key)
);
alter table so7_user_unlocks enable row level security;
drop policy if exists "so7_user_unlocks_select" on so7_user_unlocks;
create policy "so7_user_unlocks_select" on so7_user_unlocks for select to authenticated
  using (user_id = auth.uid());

-- 対局が終了した瞬間（勝利判定、victory.jsのcheckForVictory()）に呼ばれ、その対局の
-- 参加者全員（so7_game_seatsのuser_id）へ一定額を付与する。オンライン対戦は複数の
-- クライアント（勝者自身・傍観者それぞれ）がほぼ同時にcheckForVictory()で勝利を検知
-- するため、同じgame_idに対して複数回呼ばれる前提で設計する必要がある——so7_gamesに
-- 追加したcurrency_awardedフラグで「1ゲーム1回」だけに制限し、既に付与済みなら
-- 何もせず正常終了する（エラーにはしない。呼び出し側が結果を気にせず気軽に呼べるように
-- するため）。
-- ユーザー確認済み「対局終了毎に一定額」に加えて「勝利時にボーナス」も併用する。
-- p_winner_seat（'A'|'B'|'C'|'D'、victory.jsが検知した実際の勝者の座席、
-- so7_game_seats.seatと同じ表記）が渡されていれば、その座席のuser_idにだけ
-- p_winner_bonusを上乗せする。
-- ユーザー要望「対戦終了時にお金がもらえる演出を追加したい」への対応で、戻り値を
-- voidからint（呼び出し元=auth.uid()自身が実際に受け取った額、対象外/既に付与済みなら
-- 0）に変更した。複数クライアントがほぼ同時に呼んでも、実際にこの関数を実行して
-- currency_awardedを立てた1クライアントだけが自分の本当の受取額を得る（先に他の
-- クライアントが付与済みだった場合は0が返るため、演出を出さないよう呼び出し側
-- （currency-display.jsのshowCurrencyAwardEffect）で判定する）。
alter table so7_games add column if not exists currency_awarded boolean not null default false;

drop function if exists so7_award_match_currency(text, int);
drop function if exists so7_award_match_currency(text, int, text, int);
create or replace function so7_award_match_currency(
  p_game_id text,
  p_amount int default 50,
  p_winner_seat text default null,
  p_winner_bonus int default 30
)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_already boolean;
  r record;
  v_grant int;
  v_my_grant int := 0;
begin
  select currency_awarded into v_already from so7_games where id = p_game_id for update;
  if v_already is null then
    raise exception 'game_not_found';
  end if;
  if v_already then
    return 0;
  end if;

  for r in select user_id, seat from so7_game_seats where game_id = p_game_id loop
    v_grant := p_amount + case when r.seat = p_winner_seat then p_winner_bonus else 0 end;
    insert into so7_user_currency (user_id, balance, updated_at)
    values (r.user_id, v_grant, now())
    on conflict (user_id) do update
      set balance = so7_user_currency.balance + v_grant, updated_at = now();
    if r.user_id = auth.uid() then
      v_my_grant := v_grant;
    end if;
  end loop;

  -- 対局が終わったので status を 'finished' にする（currency_awardedと同じ「1ゲーム1回」の
  -- タイミング）。これで終了した対局が getMyActiveGames()（status<>'open'）の「再接続で続けられる
  -- 対局」一覧に残り続けず、掃除を待たずに消える（#77の副次対応。BOOTSTRAP側のstatus='playing'と対）。
  update so7_games set currency_awarded = true, status = 'finished' where id = p_game_id;
  return v_my_grant;
end;
$$;
revoke execute on function so7_award_match_currency(text, int, text, int) from public;
grant execute on function so7_award_match_currency(text, int, text, int) to authenticated;

-- ユーザー確認済み「ログインボーナス（日次）」。1日1回、ログイン中に呼ぶと一定額もらえる
-- （online.jsのclaimDailyLoginBonus参照、ログイン直後に自動で呼ぶ）。既に本日分を
-- 受け取り済みなら何もせず0を返す（エラーにはしない）。
alter table so7_user_currency add column if not exists last_daily_bonus_date date;
-- 【#953・続き1003】連続ログイン日数（ユーザー選択「連続ログイン日数を見せる」）。
--   ⚠ 既に在る人は 0 から始まる＝**次に受け取った時に 1 になる**（嘘の数字を出さない）。
alter table so7_user_currency add column if not exists daily_bonus_streak int not null default 0;

-- 🔴🔴【続き1004】**古い署名を先に消す。** 2026-12-05 に実害が出た: 本番には
--   引数を持たない古い版（so7_claim_daily_login_bonus()、20固定）が残っていて、
--   下の p_amount つきを作った瞬間に**同じ名前の関数が2つ**になり、PostgREST が
--   「どちらを呼べばいいか選べない」（PGRST203）で**ログインボーナスが誰ももらえなく**なった。
--   ⚠ create or replace は**引数が違えば別物として増える**（置き換えてくれない）。
--   ⚠ 消しても困らない: 中身は下の新しい方と同じ（20コイン・1日1回）＋連続日数。
-- 🔴🔴【2026-12-06・続き1016】**この区画には、もう関数を作らない。**
--   ここに `so7_claim_daily_login_bonus(p_amount int default 20)` を作っていたが、
--   **同じ関数が下の続き924 の区画でも作り直されていた**（あちらが正）。続き1003 で
--   連続ログイン日数を足した時、**古いこちらの方を直してしまった**ので:
--     ・全文を流すと下の区画が上書きし、**連続日数が消える**
--     ・しかも続き1004 でアプリを `p_amount` 付きの呼び方に縛ったので、
--       全文を流した後は **PGRST202 でログインボーナスが丸ごと出なくなる**
--   （ローカルに本物の4人対戦を立てて測って見つけた＝続き1016）。
--   ⇒ **正は下の「【続き924】お金の口が…」の区画ひとつだけ**にした。連続日数の
--     数え方もあちらへ移してある。ここに残すのは列を足す alter だけ。

-- 【#953・続き1003】連続ログイン日数を**読むだけ**の関数（画面に出すため）。
--   ⚠ 受け取りの関数と分けた理由: あちらの返り値（int）を変えると、利用者の端末の
--     キャッシュに生きている古い版のアプリでボーナスが出なくなる（続き423 の教訓）。
--   ⚠ 自分のぶんだけ（auth.uid()）。他人の連続日数は読めない。
--   ⚠ 行がまだ無い人・古い行の人は 0 を返す（画面はその時は何も出さない）。
create or replace function so7_get_daily_bonus_streak()
returns int
language sql
security definer
set search_path = public, extensions
as $$
  select coalesce((select daily_bonus_streak from so7_user_currency where user_id = auth.uid()), 0);
$$;
revoke execute on function so7_get_daily_bonus_streak() from public;
grant execute on function so7_get_daily_bonus_streak() to authenticated;

-- ユーザー要望「CPU戦（1人用）で勝利したらお金ももらえるようにしてあげたい」。
-- ユーザー確定方針: 勝つたびに毎回20コイン（1日の上限なし）。オンライン対戦の
-- so7_award_match_currencyと違い、game_id（実際のオンライン対局）が無いローカルCPU戦
-- 専用のため、本人（auth.uid()）の残高にそのまま加算するだけの独立関数にする。
-- クライアント側(online.js awardCpuWinCurrency → victory.js)は「人間が勝った時」だけ
-- 呼ぶ（CPUが勝った時は呼ばない）。未ログインならそもそもclientが無く呼ばれない。
-- 🔴【2026-12-06・続き1016】**この区画には、もう関数を作らない。**（上のログインボーナスと
--   同じ話。ここに在った `so7_award_cpu_win(p_amount int default 20)` は**金額が引数で
--   1日の上限も無い**版＝続き924 で塞いだはずの形だった。正は下の続き924 の区画。
--   ⚠ 続き1004 でここに足した `drop function if exists so7_award_cpu_win();` も一緒に消した
--   ——あれは**下で作る正しい版（1日の上限つき）を、全文を流す途中で落としていた**。

-- 購入。呼び出し元(auth.uid())自身の残高から差し引き、所持済みリストへ追加する。
-- 残高不足・購入済みの場合は例外を投げるだけで、残高・所持リストとも一切変更しない
-- （呼び出し側main.js/shop.jsがtry/catchでエラー内容に応じたメッセージを出す想定）。
create or replace function so7_purchase_item(p_item_key text, p_cost int)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_balance int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if exists (select 1 from so7_user_unlocks where user_id = v_uid and item_key = p_item_key) then
    raise exception 'already_owned';
  end if;
  select balance into v_balance from so7_user_currency where user_id = v_uid for update;
  if v_balance is null then
    v_balance := 0;
  end if;
  if v_balance < p_cost then
    raise exception 'insufficient_balance';
  end if;

  insert into so7_user_currency (user_id, balance, updated_at)
  values (v_uid, -p_cost, now())
  on conflict (user_id) do update
    set balance = so7_user_currency.balance - p_cost, updated_at = now();
  insert into so7_user_unlocks (user_id, item_key) values (v_uid, p_item_key);
end;
$$;
revoke execute on function so7_purchase_item(text, int) from public;
grant execute on function so7_purchase_item(text, int) to authenticated;

-- ユーザー要望「管理者モードで自分の通貨を自由に増やせるように」（テスト用）。
-- 誰でも実行できてしまっては通貨の不正取得になるため、開発者本人のGoogleアカウント
-- （auth.jwt()->>'email'）だけに制限する。クライアント側(online.jsのisAdminUser)の
-- チェックはUI表示の出し分けだけで、本当の制限はここ（サーバー側）で行っている——
-- 他のユーザーがこの関数を直接呼んでも'not_authorized'で拒否される。
-- ★重要: このメールアドレスが実際の管理者アカウントと一致しているか確認すること。
create or replace function so7_admin_grant_currency(p_amount int)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := auth.jwt() ->> 'email';
  v_balance int;
begin
  if v_uid is null or (v_email is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and v_email is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  insert into so7_user_currency (user_id, balance, updated_at)
  values (v_uid, p_amount, now())
  on conflict (user_id) do update
    set balance = so7_user_currency.balance + p_amount, updated_at = now()
  returning balance into v_balance;
  return v_balance;
end;
$$;
revoke execute on function so7_admin_grant_currency(int) from public, anon;
grant execute on function so7_admin_grant_currency(int) to authenticated;

-- ユーザー要望「サイトの利用状況（ログイン数・訪問数・誰がログイン中か）がわかるように
-- したい」。個々の訪問記録・最終ログイン日時は誰でも見られる情報にしたくないため、
-- 生テーブルへのSELECTは一切許可しない（RLS有効化のみ、ポリシー無し＝so7_game_passwordsと
-- 同じ「原則拒否」）。開発者本人だけが呼べるso7_get_admin_stats()経由の集計値だけを返す。
create table if not exists so7_visit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null
);
alter table so7_visit_log enable row level security;
drop policy if exists "so7_visit_log_insert" on so7_visit_log;
create policy "so7_visit_log_insert" on so7_visit_log for insert to anon, authenticated
  with check (true);

-- 「今ログイン中かどうか」の判定用に、最終アクセス日時をso7_user_profilesへ追加する
-- （online.jsのtouchPresence、ログイン直後・数分おきに呼ばれる）。
alter table so7_user_profiles add column if not exists last_seen_at timestamptz;

-- ユーザー要望「『オープニングBGMの音量』ではなくて『BGM』でよい。BGM全体の音量を
-- 調整できるように」。options-menu.jsのBGMマスター音量スライダーを保存する列。
-- ハマりどころ（online.jsのコメント参照、以前sound_volume_opening_bgmで同じ問題が
-- 発生済み）: この列が存在しない間にonline.jsのloadMyPreferences()のSELECT文へ
-- 追加すると、1つの列が無いだけでSELECT文全体がエラーになり、他の設定（ロックエリア
-- 表示・効果音音量・モーダル表示時間等）まで丸ごと読み込めなくなる。そのため、この
-- SQLを実行し終えるまではonline.js側は意図的にSELECT文へ追加していない
-- （保存(saveMyPreference)はこの列がある前提で先に有効化してある。保存自体は
-- 1設定ごとの独立したUPDATEのため、列が無ければその保存だけ失敗するが他の設定には
-- 影響しない）。
alter table so7_user_profiles add column if not exists sound_volume_bgm numeric;

-- ユーザー要望「オプションの基本設定はすべてアカウントに紐づけるようにしてください」への
-- 対応。2D表示切り替え（タブレット点滅対策）とカード効果の自動処理ON/OFFも、他の基本設定
-- （効果音量・アニメーション設定等）と同じくアカウントへ保存するようにする。
alter table so7_user_profiles add column if not exists flatten_2d_mode boolean;
alter table so7_user_profiles add column if not exists card_auto_processing_enabled boolean;

-- ユーザー要望「相手の基本時間のカウントダウンを表示/非表示できるようにしてほしい」
-- （src/motion-prefs.jsのopponentBaseTimerVisible、src/options-menu.jsの基本設定）。
-- デフォルトは非表示（列がnullの間はクライアント側のfalseデフォルトのまま）。
alter table so7_user_profiles add column if not exists opponent_base_timer_visible boolean;

-- ユーザー報告2026-08-17「PCで物語チュートリアルを最後までやったのにスマホだと最初から（同じ
-- アカウント）」。従来この進捗はlocalStorage（端末ローカル）にしか無かったため端末間で共有され
-- なかった。intro_seen/tutorial_completed/eidos_easy_cleared等のフラグをjsonbでアカウントに保存し、
-- eidos-story.jsのstartEidosStoryが起動時にfetchMyEidosProgressで取得してローカルへマージする。
alter table so7_user_profiles add column if not exists eidos_progress jsonb;

-- ユーザー方針（2026-07-30）「ゲスト（匿名ログイン）はプレイヤーとして戦績登録しない・
-- 戦績上は『ゲスト（名前）』表示」。ログイン種別（匿名か否か）を各ユーザーのプロフィールに
-- 記録し、戦績連携（online.jsのfetchGuestUserIds/submitStatsMatchResult）が参照する。
alter table so7_user_profiles add column if not exists is_guest boolean not null default false;

create or replace function so7_touch_presence()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  update so7_user_profiles set last_seen_at = now() where user_id = auth.uid();
end;
$$;
revoke execute on function so7_touch_presence() from public;
grant execute on function so7_touch_presence() to authenticated;

-- 管理者専用（開発者のGoogleアカウントのみ）。総ユーザー数・総訪問数・本日の訪問数・
-- 直近5分以内にlast_seen_atが更新された「ログイン中」ユーザーの表示名一覧をまとめて返す。
-- ★重要: このメールアドレスが実際の管理者アカウントと一致しているか確認すること。
create or replace function so7_get_admin_stats()
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_email text := auth.jwt() ->> 'email';
  v_result json;
begin
  if (v_email is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and v_email is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  select json_build_object(
    'totalUsers', (select count(*) from so7_user_profiles),
    'totalVisits', (select count(*) from so7_visit_log),
    'visitsToday', (select count(*) from so7_visit_log where created_at >= current_date),
    'onlineUsers', (
      select coalesce(json_agg(json_build_object(
        'displayName', coalesce(display_name, '(未設定)'),
        'lastSeenAt', last_seen_at
      ) order by last_seen_at desc), '[]'::json)
      from so7_user_profiles
      where last_seen_at >= now() - interval '5 minutes'
    )
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function so7_get_admin_stats() from public;
grant execute on function so7_get_admin_stats() to authenticated;

-- ユーザー要望「登録ユーザーのユーザー名とアドレスを一覧したい。ログイン履歴も
-- さかのぼれるようにしたい」への対応。管理者専用（開発者のGoogleアカウントのみ、
-- so7_get_admin_stats等と同じauth.jwt()チェック）。auth.usersはSECURITY DEFINERの
-- 内部でのみ参照でき、クライアントから直接SELECTすることはできない。
-- ★重要: このメールアドレスが実際の管理者アカウントと一致しているか確認すること。
-- この2つの関数は後半（続き405）で戻り値を table から jsonb へ作り直しているため、
-- 既に新しい版が入っているDBに対して create or replace すると
-- 「cannot change return type of existing function」でファイル全体が止まる。
-- 全文コピペで通るように、定義のたびに先に drop しておく。
drop function if exists so7_get_admin_user_list();
create or replace function so7_get_admin_user_list()
returns table (
  user_id uuid,
  email text,
  display_name text,
  created_at timestamptz,
  last_seen_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    select u.id, u.email, p.display_name, u.created_at, p.last_seen_at
    from auth.users u
    left join so7_user_profiles p on p.user_id = u.id
    order by u.created_at desc;
end;
$$;
revoke execute on function so7_get_admin_user_list() from public;
grant execute on function so7_get_admin_user_list() to authenticated;

-- ログイン履歴（実体はso7_visit_log、ページを開くたびの訪問記録）を新しい順に
-- ページングしながら遡れるようにする。p_offsetを増やしながら呼び出す想定。
-- この2つの関数は後半（続き405）で戻り値を table から jsonb へ作り直しているため、
-- 既に新しい版が入っているDBに対して create or replace すると
-- 「cannot change return type of existing function」でファイル全体が止まる。
-- 全文コピペで通るように、定義のたびに先に drop しておく。
drop function if exists so7_get_admin_visit_log(int, int);
create or replace function so7_get_admin_visit_log(p_limit int default 200, p_offset int default 0)
returns table (
  created_at timestamptz,
  user_id uuid,
  email text,
  display_name text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    select v.created_at, v.user_id, u.email, p.display_name
    from so7_visit_log v
    left join auth.users u on u.id = v.user_id
    left join so7_user_profiles p on p.user_id = v.user_id
    order by v.created_at desc
    limit p_limit offset p_offset;
end;
$$;
revoke execute on function so7_get_admin_visit_log(int, int) from public;
grant execute on function so7_get_admin_visit_log(int, int) to authenticated;

-- 追加機能（続き60）: 試練の儀式・マスチェンジ等「到達効果を得ない」移動を、駒トークン
-- 自身に付けたarrival_suppressedフラグで表す。remote-move-animator.js（他プレイヤーの
-- 操作を差分検知して到達を再現する仕組み）が、これを見て誤って到達を再現しないように
-- するための目印（隠すべき情報ではない＝手札のcard_idのような機密性は無いので、
-- 下のso7_game_tokens_visibleビューでもマスクせずそのまま公開する）。
alter table so7_game_tokens add column if not exists arrival_suppressed boolean not null default false;

-- so7_game_tokens_visibleの再定義（列の追加は末尾にしか置けない制約は既存コメント通り）。
create or replace view so7_game_tokens_visible as
select
  t.game_id,
  t.token_id,
  t.kind,
  case
    when t.zone = 'hand' then
      case when exists (
        select 1 from so7_game_seats s
        where s.game_id = t.game_id and s.seat = t.hand_player and s.user_id = auth.uid()
      ) then t.card_id else null end
    else
      case when t.face_up then t.card_id else null end
  end as card_id,
  t.face_up,
  t.color,
  t.piece_player,
  t.zone,
  t.row,
  t.col,
  t.side,
  t.idx,
  t.hand_player,
  t.order_index,
  t.reveal_source,
  t.arrival_suppressed,
  -- マイデッキ戦の「所有者の印」。隠す情報ではない（全員がその札を所有者の裏面で見るため）
  -- のでマスクせず公開する。card_idは従来通り上のcaseでマスクされる。
  t.my_deck_owner
from so7_game_tokens t
where exists (
  select 1 from so7_game_seats s where s.game_id = t.game_id and s.user_id = auth.uid()
);
grant select on so7_game_tokens_visible to authenticated;

-- so7_apply_and_commitの再定義（arrival_suppressedをinsert列に追加しただけで、
-- それ以外は直前の定義と同じ）。
create or replace function so7_apply_and_commit(
  p_game_id text,
  p_expected_version int,
  p_games_patch jsonb,
  p_tokens jsonb,
  p_piles jsonb
) returns void
language plpgsql
security definer
as $$
declare
  v_current_version int;
begin
  select version into v_current_version from so7_games where id = p_game_id for update;
  if v_current_version is null then
    raise exception 'game_not_found';
  end if;
  if v_current_version <> p_expected_version then
    raise exception 'version_conflict';
  end if;

  delete from so7_game_tokens where game_id = p_game_id;
  insert into so7_game_tokens (
    game_id, token_id, kind, card_id, face_up, color, piece_player,
    zone, row, col, side, idx, hand_player, reveal_source, arrival_suppressed, my_deck_owner, order_index
  )
  select
    p_game_id,
    t->>'token_id',
    t->>'kind',
    t->>'card_id',
    coalesce((t->>'face_up')::boolean, false),
    t->>'color',
    t->>'piece_player',
    t->>'zone',
    (t->>'row')::int,
    (t->>'col')::int,
    t->>'side',
    (t->>'idx')::int,
    t->>'hand_player',
    t->>'reveal_source',
    coalesce((t->>'arrival_suppressed')::boolean, false),
    t->>'my_deck_owner',
    coalesce((t->>'order_index')::int, 0)
  from jsonb_array_elements(p_tokens) as t;

  delete from so7_game_piles where game_id = p_game_id;
  insert into so7_game_piles (game_id, pile_name, cards)
  select p_game_id, p->>'pile_name', p->'cards'
  from jsonb_array_elements(p_piles) as p;

  update so7_games set
    active_players = coalesce(p_games_patch->'active_players', active_players),
    turn_player = coalesce(p_games_patch->>'turn_player', turn_player),
    turn_number = coalesce((p_games_patch->>'turn_number')::int, turn_number),
    round_number = coalesce((p_games_patch->>'round_number')::int, round_number),
    start_player = coalesce(p_games_patch->>'start_player', start_player),
    status = coalesce(p_games_patch->>'status', status),
    timer_config = coalesce(p_games_patch->'timer_config', timer_config),
    pending_final_lock = coalesce(p_games_patch->'pending_final_lock', pending_final_lock),
    pending_contact = coalesce(p_games_patch->'pending_contact', pending_contact),
    version = version + 1
  where id = p_game_id;
end;
$$;

-- 追加機能（続き63）: 管理者ダッシュボードで「取得に失敗しました: structure of query
-- does not match function result type」というエラーが発生していた不具合の修正。
-- auth.usersのemail列は実際にはcharacter varying(255)型だが、以前の定義では
-- returns table(email text)に対してu.emailをそのまま（キャスト無し）で返しており、
-- PL/pgSQLのRETURN QUERYが要求する型の完全一致に違反していた（varcharとtextは
-- 通常のSELECTでは区別なく扱えるが、RETURN QUERYの行タイプ照合ではこの違いが
-- エラーになる）。u.email::textと明示キャストするだけで直る。
-- この2つの関数は後半（続き405）で戻り値を table から jsonb へ作り直しているため、
-- 既に新しい版が入っているDBに対して create or replace すると
-- 「cannot change return type of existing function」でファイル全体が止まる。
-- 全文コピペで通るように、定義のたびに先に drop しておく。
drop function if exists so7_get_admin_user_list();
create or replace function so7_get_admin_user_list()
returns table (
  user_id uuid,
  email text,
  display_name text,
  created_at timestamptz,
  last_seen_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    select u.id, u.email::text, p.display_name, u.created_at, p.last_seen_at
    from auth.users u
    left join so7_user_profiles p on p.user_id = u.id
    order by u.created_at desc;
end;
$$;
revoke execute on function so7_get_admin_user_list() from public;
grant execute on function so7_get_admin_user_list() to authenticated;

-- この2つの関数は後半（続き405）で戻り値を table から jsonb へ作り直しているため、
-- 既に新しい版が入っているDBに対して create or replace すると
-- 「cannot change return type of existing function」でファイル全体が止まる。
-- 全文コピペで通るように、定義のたびに先に drop しておく。
drop function if exists so7_get_admin_visit_log(int, int);
create or replace function so7_get_admin_visit_log(p_limit int default 200, p_offset int default 0)
returns table (
  created_at timestamptz,
  user_id uuid,
  email text,
  display_name text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    select v.created_at, v.user_id, u.email::text, p.display_name
    from so7_visit_log v
    left join auth.users u on u.id = v.user_id
    left join so7_user_profiles p on p.user_id = v.user_id
    order by v.created_at desc
    limit p_limit offset p_offset;
end;
$$;
revoke execute on function so7_get_admin_visit_log(int, int) from public;
grant execute on function so7_get_admin_visit_log(int, int) to authenticated;

-- 追加機能（続き64）: 「タイマーをオン、オフ」ボタン（ユーザー要望「押すと参加プレイヤー
-- 全員に承認拒否モーダルが出る。拒否が3回連続したらそのプレイヤーはこの対局中この
-- ボタンを押せなくなる」）。pending_final_lock/pending_contactと同じ「保留→queueの
-- 先頭から順に承認、誰か1人でも却下すればnullに戻す」パターンをもう1つ追加する。
-- timer_toggle_reject_streakは座席ごとの連続却下回数（jsonb、例: {"A": 2, "B": 0}）で、
-- 誰が何回連続で却下されたかは隠す必要の無い公開情報のためマスク無しでそのまま持つ。
alter table so7_games add column if not exists pending_timer_toggle jsonb;
alter table so7_games add column if not exists timer_toggle_reject_streak jsonb not null default '{}'::jsonb;

-- so7_apply_and_commitの再定義（pending_timer_toggle/timer_toggle_reject_streakを
-- insert対象の列に追加しただけで、それ以外は直前の定義と同じ）。
create or replace function so7_apply_and_commit(
  p_game_id text,
  p_expected_version int,
  p_games_patch jsonb,
  p_tokens jsonb,
  p_piles jsonb
) returns void
language plpgsql
security definer
as $$
declare
  v_current_version int;
begin
  select version into v_current_version from so7_games where id = p_game_id for update;
  if v_current_version is null then
    raise exception 'game_not_found';
  end if;
  if v_current_version <> p_expected_version then
    raise exception 'version_conflict';
  end if;

  delete from so7_game_tokens where game_id = p_game_id;
  insert into so7_game_tokens (
    game_id, token_id, kind, card_id, face_up, color, piece_player,
    zone, row, col, side, idx, hand_player, reveal_source, arrival_suppressed, my_deck_owner, order_index
  )
  select
    p_game_id,
    t->>'token_id',
    t->>'kind',
    t->>'card_id',
    coalesce((t->>'face_up')::boolean, false),
    t->>'color',
    t->>'piece_player',
    t->>'zone',
    (t->>'row')::int,
    (t->>'col')::int,
    t->>'side',
    (t->>'idx')::int,
    t->>'hand_player',
    t->>'reveal_source',
    coalesce((t->>'arrival_suppressed')::boolean, false),
    t->>'my_deck_owner',
    coalesce((t->>'order_index')::int, 0)
  from jsonb_array_elements(p_tokens) as t;

  delete from so7_game_piles where game_id = p_game_id;
  insert into so7_game_piles (game_id, pile_name, cards)
  select p_game_id, p->>'pile_name', p->'cards'
  from jsonb_array_elements(p_piles) as p;

  update so7_games set
    active_players = coalesce(p_games_patch->'active_players', active_players),
    turn_player = coalesce(p_games_patch->>'turn_player', turn_player),
    turn_number = coalesce((p_games_patch->>'turn_number')::int, turn_number),
    round_number = coalesce((p_games_patch->>'round_number')::int, round_number),
    start_player = coalesce(p_games_patch->>'start_player', start_player),
    status = coalesce(p_games_patch->>'status', status),
    timer_config = coalesce(p_games_patch->'timer_config', timer_config),
    pending_final_lock = coalesce(p_games_patch->'pending_final_lock', pending_final_lock),
    pending_contact = coalesce(p_games_patch->'pending_contact', pending_contact),
    pending_timer_toggle = coalesce(p_games_patch->'pending_timer_toggle', pending_timer_toggle),
    timer_toggle_reject_streak = coalesce(p_games_patch->'timer_toggle_reject_streak', timer_toggle_reject_streak),
    version = version + 1
  where id = p_game_id;
end;
$$;

-- 追加機能（続き66）: 「カード効果の自動処理」モードのオン/オフも、タイマーオン/オフと
-- 同じ「参加プレイヤー全員の承認」制にする（ユーザー要望「1人だけ自動処理モードとかだと
-- 変な挙動になっちゃいそうなので全員が同じモードの方が良い」）。実際の有効値
-- （isAutoProcessingEnabled）自体はtimer_configと違いサーバー側の同期カラムを持たず
-- 各クライアントが個別に持つ設定のため、ここではpending_auto_processing_toggle
-- （承認待ちキューの進行管理）だけを追加する。
alter table so7_games add column if not exists pending_auto_processing_toggle jsonb;

-- so7_apply_and_commitの再定義（pending_auto_processing_toggleをinsert対象の列に
-- 追加しただけで、それ以外は直前の定義と同じ）。
create or replace function so7_apply_and_commit(
  p_game_id text,
  p_expected_version int,
  p_games_patch jsonb,
  p_tokens jsonb,
  p_piles jsonb
) returns void
language plpgsql
security definer
as $$
declare
  v_current_version int;
begin
  select version into v_current_version from so7_games where id = p_game_id for update;
  if v_current_version is null then
    raise exception 'game_not_found';
  end if;
  if v_current_version <> p_expected_version then
    raise exception 'version_conflict';
  end if;

  delete from so7_game_tokens where game_id = p_game_id;
  insert into so7_game_tokens (
    game_id, token_id, kind, card_id, face_up, color, piece_player,
    zone, row, col, side, idx, hand_player, reveal_source, arrival_suppressed, my_deck_owner, order_index
  )
  select
    p_game_id,
    t->>'token_id',
    t->>'kind',
    t->>'card_id',
    coalesce((t->>'face_up')::boolean, false),
    t->>'color',
    t->>'piece_player',
    t->>'zone',
    (t->>'row')::int,
    (t->>'col')::int,
    t->>'side',
    (t->>'idx')::int,
    t->>'hand_player',
    t->>'reveal_source',
    coalesce((t->>'arrival_suppressed')::boolean, false),
    t->>'my_deck_owner',
    coalesce((t->>'order_index')::int, 0)
  from jsonb_array_elements(p_tokens) as t;

  delete from so7_game_piles where game_id = p_game_id;
  insert into so7_game_piles (game_id, pile_name, cards)
  select p_game_id, p->>'pile_name', p->'cards'
  from jsonb_array_elements(p_piles) as p;

  update so7_games set
    active_players = coalesce(p_games_patch->'active_players', active_players),
    turn_player = coalesce(p_games_patch->>'turn_player', turn_player),
    turn_number = coalesce((p_games_patch->>'turn_number')::int, turn_number),
    round_number = coalesce((p_games_patch->>'round_number')::int, round_number),
    start_player = coalesce(p_games_patch->>'start_player', start_player),
    status = coalesce(p_games_patch->>'status', status),
    timer_config = coalesce(p_games_patch->'timer_config', timer_config),
    pending_final_lock = coalesce(p_games_patch->'pending_final_lock', pending_final_lock),
    pending_contact = coalesce(p_games_patch->'pending_contact', pending_contact),
    pending_timer_toggle = coalesce(p_games_patch->'pending_timer_toggle', pending_timer_toggle),
    timer_toggle_reject_streak = coalesce(p_games_patch->'timer_toggle_reject_streak', timer_toggle_reject_streak),
    pending_auto_processing_toggle = coalesce(p_games_patch->'pending_auto_processing_toggle', pending_auto_processing_toggle),
    -- マイデッキ戦フラグ（BOOTSTRAP_GAME時にだけ patch に含まれる。boolean列なので ->> して ::boolean）。
    my_deck_mode = coalesce((p_games_patch->>'my_deck_mode')::boolean, my_deck_mode),
    version = version + 1
  where id = p_game_id;
end;
$$;

-- ユーザー要望（続き95）「対戦終了時、負けた方にもお金獲得演出モーダルを出したい」への
-- 対応。so7_award_match_currencyは元々「1ゲーム1回だけ実際に残高を付与する」設計で、
-- 2回目以降の呼び出し（同じゲームに対して他クライアントが先に付与済みだった場合）は
-- 単純に0を返していた。オンライン対戦は勝者・敗者それぞれのクライアントがほぼ同時に
-- checkForVictory()経由でこの関数を呼ぶため、実際には全員へ正しく残高が付与されていても
-- 「先に実行が完了した1クライアントだけ」が非ゼロの戻り値を得て演出モーダルを表示でき、
-- もう一方（多くの場合、勝利判定からの一連の処理が長い勝者側が先に完了しやすく、
-- 結果的に敗者側が0を受け取って演出が出ない）は演出無しのままになっていた。
-- 修正: 既に付与済み(v_already=true)の場合でも、残高は二重に増やさず、呼び出し元
-- (auth.uid())自身が「本来いくら受け取ったか」を決定的に計算して返すようにした
-- （p_amount・p_winner_bonusはランダム要素が無いため、後から計算しても一致する）。
-- これにより、呼び出し順に関わらず勝者・敗者の両方のクライアントが自分の受取額を
-- 正しく受け取り、victory.js側の`if (amount > 0) showCurrencyAwardModal(amount)`が
-- 両方の画面で正しく発火するようになる。関数シグネチャ（引数・戻り値の型）は
-- 変えていないため、online.js側の呼び出しコードの変更は不要。
create or replace function so7_award_match_currency(
  p_game_id text,
  p_amount int default 50,
  p_winner_seat text default null,
  p_winner_bonus int default 30
)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_already boolean;
  r record;
  v_grant int;
  v_my_grant int := 0;
  v_my_seat text;
begin
  select currency_awarded into v_already from so7_games where id = p_game_id for update;
  if v_already is null then
    raise exception 'game_not_found';
  end if;

  select seat into v_my_seat from so7_game_seats where game_id = p_game_id and user_id = auth.uid();

  if v_already then
    -- 既に他クライアントが付与済み。残高はもう変更せず、演出表示のためだけに
    -- 「本来いくら受け取ったか」を計算して返す。
    if v_my_seat is null then
      return 0;
    end if;
    return p_amount + case when v_my_seat = p_winner_seat then p_winner_bonus else 0 end;
  end if;

  for r in select user_id, seat from so7_game_seats where game_id = p_game_id loop
    v_grant := p_amount + case when r.seat = p_winner_seat then p_winner_bonus else 0 end;
    insert into so7_user_currency (user_id, balance, updated_at)
    values (r.user_id, v_grant, now())
    on conflict (user_id) do update
      set balance = so7_user_currency.balance + v_grant, updated_at = now();
    if r.user_id = auth.uid() then
      v_my_grant := v_grant;
    end if;
  end loop;

  -- 対局が終わったので status を 'finished' にする（currency_awardedと同じ「1ゲーム1回」の
  -- タイミング）。これで終了した対局が getMyActiveGames()（status<>'open'）の「再接続で続けられる
  -- 対局」一覧に残り続けず、掃除を待たずに消える（#77の副次対応。BOOTSTRAP側のstatus='playing'と対）。
  update so7_games set currency_awarded = true, status = 'finished' where id = p_game_id;
  return v_my_grant;
end;
$$;

-- 追加機能: アプリ内「不具合報告」（ユーザー要望）。オプションから誰でもコメントを送れ、
-- その時点のアクションログ・コンソールログ・状況（バージョン/UA/部屋ID等）を自動で添付する。
-- 生ログは管理者だけが読めるようにし（RLSでSELECTは誰にも開けず、so7_get_admin_bug_reports
-- 経由の管理者だけが見られる）、INSERTはログインしていない人も可（下のポリシー参照）。
create table if not exists so7_bug_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  comment text not null,
  action_log text,
  console_log text,
  context jsonb,
  resolved boolean not null default false
);
alter table so7_bug_reports enable row level security;
-- SELECTポリシーは作らない（誰も直接は読めない。管理者は下のSECURITY DEFINER関数経由で読む）。
drop policy if exists "so7_bug_reports_insert" on so7_bug_reports;
-- 【2026-10-11・続き572】**anon（ログインしていない人）も書けるようにした。**
-- 以前は `to authenticated` だけだったので、試遊の入口（?trial。ログインを一切しない）から
-- 報告を送ると、ここで弾かれて「送信に失敗しました」としか出なかった。10/17 のクラファン
-- 公開で来る人は**まさにこの経路**で遊ぶので、不具合に当たっても1件も届かない状態だった。
-- 訪問記録（so7_visit_log）は元から anon に開けてあり、それと同じ扱いにする。
--
-- トレードオフ（承知の上）: 公開鍵があれば誰でも書き込める＝いたずらで行が増やせる。ただし
-- ①SELECTポリシーは無いので**書いた本人にも読めない**（情報は漏れない）②溜まっても管理者
-- ダッシュボードの「全部対処済みにする」で畳める③元に戻すのは `to anon, authenticated` を
-- `to authenticated` に戻すだけ。届かない方が痛いので開ける側に倒した。
create policy "so7_bug_reports_insert" on so7_bug_reports for insert to anon, authenticated
  with check (user_id = auth.uid() or user_id is null);

-- 管理者（メール一致）だけが不具合報告の一覧を読める。so7_get_admin_visit_log等と同じ方式。
-- 🔴【続き604・2026-10-20】**この drop が無いと、ファイル全体の2回目の実行が落ちる。**
-- 続き602 でこの関数の戻り値の列を増やした（ファイル末尾で drop → 作り直している）ので、
-- 2回目以降は「DBは12列・ここは9列」となり、この create or replace が
-- `cannot change return type of existing function` で止まる（実際にユーザーが踏んだ）。
-- このファイルの既存の作法（so7_get_admin_visit_log / so7_get_admin_user_list は
-- **どの定義の前にも drop が置いてある**）に合わせる。
drop function if exists so7_get_admin_bug_reports();
create or replace function so7_get_admin_bug_reports()
returns table (
  id bigint,
  created_at timestamptz,
  email text,
  display_name text,
  comment text,
  action_log text,
  console_log text,
  context jsonb,
  resolved boolean
)
language sql
security definer
set search_path = public
as $$
  select b.id, b.created_at, u.email, p.display_name,
         b.comment, b.action_log, b.console_log, b.context, b.resolved
  from so7_bug_reports b
  left join auth.users u on u.id = b.user_id
  left join so7_user_profiles p on p.user_id = b.user_id
  where (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
  order by b.created_at desc
$$;
revoke execute on function so7_get_admin_bug_reports() from public;
grant execute on function so7_get_admin_bug_reports() to authenticated;

-- 🔴【続き782・2026-11-21】**一覧用の軽い版**と**1件用**に分ける。
--   症状: so7_get_admin_bug_reports が statement timeout（57014）で落ち、
--         管理者ダッシュボードの不具合報告が**1件も開けなくなった**（報告 722件の時点で実測）。
--   原因: あの関数は**全件ぶんの大きい列**（action_log / console_log / context）を作る。
--         2026-11-10（557件）にも同じ事故が起きていて、その時は PostgREST の列選択で凌いだが、
--         **あれは「送る量」を減らすだけでサーバーの仕事は減らない**ので、件数が増えてまた落ちた。
--         ⚠ とくに context は動作確認（📱 実機の動作確認を送る）の計測が丸ごと入るので1件が重い。
--   ⇒ 一覧は**大きい列を1つも作らず**、スクショのURLだけ jsonb から取り出す（->> は軽い）。
--     件数も必ず絞る（既定100・最大500）。ログと context の全文は1件ずつ取りに行く。
-- ⚠ **古い so7_get_admin_bug_reports は消さない**（画面の古い版がまだ呼ぶかもしれない）。
drop function if exists so7_get_admin_bug_reports_list(int, bigint);
create or replace function so7_get_admin_bug_reports_list(p_limit int default 100, p_before_id bigint default null)
returns table (
  id bigint,
  created_at timestamptz,
  email text,
  display_name text,
  comment text,
  resolved boolean,
  shot_url text,
  has_screen boolean
)
language sql
security definer
set search_path = public
as $$
  select b.id, b.created_at, u.email, p.display_name, b.comment, b.resolved,
         b.context ->> 'shotUrl' as shot_url,
         (b.context ? 'screen2' or b.context ? 'screen') as has_screen
  from so7_bug_reports b
  left join auth.users u on u.id = b.user_id
  left join so7_user_profiles p on p.user_id = b.user_id
  where (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
    and (p_before_id is null or b.id < p_before_id)
  order by b.id desc
  limit greatest(1, least(coalesce(p_limit, 100), 500))
$$;
revoke execute on function so7_get_admin_bug_reports_list(int, bigint) from public;
grant execute on function so7_get_admin_bug_reports_list(int, bigint) to authenticated;

-- 1件ぶんの全文（ログと context）。「詳細」「コピー」を押した時だけ呼ぶ。
drop function if exists so7_get_admin_bug_report(bigint);
create or replace function so7_get_admin_bug_report(p_id bigint)
returns table (
  id bigint,
  action_log text,
  console_log text,
  context jsonb
)
language sql
security definer
set search_path = public
as $$
  select b.id, b.action_log, b.console_log, b.context
  from so7_bug_reports b
  where (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
    and b.id = p_id
$$;
revoke execute on function so7_get_admin_bug_report(bigint) from public;
grant execute on function so7_get_admin_bug_report(bigint) to authenticated;

-- ── マイデッキ戦（マイデッキ.txt）: プレイヤーごとの持ち込みデッキを永続化する ──────────
-- デッキは { "<cardId>": <枚数>, ... } のJSONで持つ（例: {"rainbow-shard":7,"red-jump-pad":7}）。
-- 検証（7枚以上・同名7枚まで・スペシャルの3:1税・所持数）はクライアント(my-deck.js)で行い、
-- ここは素の保存先。so7_user_profilesは既にuser_id=auth.uid()のみ読み書きできるRLSなので、
-- デッキの中身（何を仕込んだか）は本人以外に漏れない。対戦中に相手へ見せるのは「マイデッキの
-- カードである」ことを示す裏面だけで、それは既存のアバター/名前と同様に対戦ステートへ載せて
-- 配る想定（プロフィール直読みではない。so7_user_profiles_selectがusing(user_id=auth.uid())で
-- 他人の行を読めないため）。
alter table so7_user_profiles add column if not exists my_deck jsonb;

-- マイデッキ戦かどうかを対局ごとに保持する（部屋作成者が対戦ロビーのトグルでON、
-- BOOTSTRAP_GAME時に1回だけ書き込む。timer_config等と同じ「対局全体で固定」の扱い）。
-- 全クライアントはこれを見て、ロックフェイズの3択（ロック／マイデッキから1枚／スキップ）を
-- 出すかどうかを決める。マイデッキ本体は so7_game_piles に "myDeck-<seat>" というパイル名で
-- 入り、so7_game_piles_visible は discard 以外の中身を返さない（枚数だけ公開）ので、相手や
-- 本人にも並び順・中身は見えず「残り枚数」だけが分かる（マイデッキ.txtの想定通り）。
alter table so7_games add column if not exists my_deck_mode boolean not null default false;

-- マイデッキ戦フェーズ5（裏面の印）: マイデッキ由来の札に付ける「所有者の席」印
-- （so7_game_tokens.my_deck_owner）は、so7_game_tokens_visibleビューが参照する都合上、上の
-- テーブル定義直後（reveal_source付近）で既に追加済み。ここでは重複防止のため何もしない。
-- 各席が選んでいるカード裏面セット。マイデッキ札を「所有者の裏面」で全員に見せるために、
-- 座席行にも持たせて全員が読めるようにする（名前・アバター・駒スキンと同じ公開情報の扱い）。
alter table so7_game_seats add column if not exists card_back_set_index int;
-- マイデッキ戦F4: 開始時の「デッキ選択」で各席が選んだデッキ（解決済み）を保存する。
-- 形: { cards:{cardId:count}, firstColor, pieceSkinIndex, petIndex, cardBackSetIndex }。
-- BOOTSTRAP_GAMEがこれを読み、マイデッキ配布・ファースト色・駒/ペット/裏面スキンの一時上書きに使う。
-- 隠す必要のある「中身」はBOOTSTRAP時にサーバー内で処理する（座席行は本人しか読めないRLS）。
alter table so7_game_seats add column if not exists selected_deck jsonb;

-- ============================================================================
-- ランク戦（フリーマッチ）フェーズ1: データ土台（2026-08-16、docs/ranked-spec.md参照）
-- ============================================================================
-- 既存の「対戦数ティア（stats-profileのランクリング）」とは別物の競技ランク。
-- ランク7段階（0=ブロンズ..6=レジェンド）×各ランク内の七色ゲージ（0..6、7で昇格）。
-- ポイント・昇格・シーズン切替のロジックはすべてこの下のSECURITY DEFINER関数で確定する
-- （クライアントを信頼しない。so7_user_currencyと同じ「SELECTだけ公開・書き込みはRPC経由」方式）。
-- このフェーズはレート土台のみ。待機キュー（マッチメイキング）はフェーズ2、対戦結果からの
-- 実際のポイント付与（結果検証込み）はフェーズ3で追加する。

create table if not exists so7_ranked_players (
  user_id uuid primary key references auth.users(id) on delete cascade,
  season_id text not null,               -- 例: '2026-08'（JSTの年月）
  rank smallint not null default 0,      -- 0=ブロンズ 1=シルバー 2=ゴールド 3=プラチナ 4=ダイヤ 5=マスター 6=レジェンド
  gauge smallint not null default 0,     -- 次ランクまでの七色ゲージ 0..6（7で昇格）
  legend_points int not null default 0,  -- LP（rank=6のときだけ意味を持つ）
  updated_at timestamptz not null default now()
);
alter table so7_ranked_players enable row level security;
-- ランクは公開情報（相手のランク表示・ランキング）なのでSELECTは全員可。書き込みは
-- INSERT/UPDATEポリシーを一切付与しない（デフォルト拒否）→ 下のRPC経由のみ。
drop policy if exists "so7_ranked_players_select" on so7_ranked_players;
create policy "so7_ranked_players_select" on so7_ranked_players for select to authenticated
  using (true);

-- シーズン終了報酬（docs/ranked-spec.md）。シーズン切替時に、前シーズンの到達ランク
-- （＝降格前の現ランク。シーズン中は降格しないのでこれがピーク）に応じた通貨を付与し、
-- 「未受取の報酬」としてここに記録する。クライアントが新シーズン初ログイン時にモーダルで
-- 見せ、so7_ranked_claim_reward()でクリアする（＝1回だけ表示。通貨自体は付与済み）。
alter table so7_ranked_players add column if not exists pending_reward_season text;
alter table so7_ranked_players add column if not exists pending_reward_rank smallint;
alter table so7_ranked_players add column if not exists pending_reward_amount int;

-- 到達ランク→シーズン終了報酬（通貨）。金額を変えたい時はここの数字を変えて再実行する。
-- 0=ブロンズ 1=シルバー 2=ゴールド 3=プラチナ 4=ダイヤ 5=マスター 6=レジェンド。
create or replace function so7_ranked_season_reward(p_rank int)
returns int
language sql
immutable
as $$
  select case
    when p_rank <= 0 then 50
    when p_rank = 1 then 100
    when p_rank = 2 then 200
    when p_rank = 3 then 350
    when p_rank = 4 then 550
    when p_rank = 5 then 800
    else 1200            -- 6以上＝レジェンド
  end;
$$;

-- 現在のシーズンID（JSTの**半年**）。cronは使わず、シーズン切替は「新シーズンに初めて
-- ランク戦に触れた時」に下の関数群が遅延で適用する。
--
-- 🔴【#697・続き740】ユーザー判断で**1か月 → 半年**にした（'2026-11' → '2026-H2'）。
--   前期 = 1〜6月（H1）／後期 = 7〜12月（H2）。
--   ⚠ **形が変わるので、そのままだと既存の行が全部「古いシーズン」扱いになり、次に
--     ランク戦へ触れた瞬間に全員が2ランク下げられる。** それを避けるため、下に
--     「古い形の season_id を新しい形へ読み替える」移行を置いてある（1回で済み、
--     何度流しても安全）。
create or replace function so7_ranked_current_season()
returns text
language sql
stable
set search_path = public, extensions
as $$
  select to_char((now() at time zone 'Asia/Tokyo'), 'YYYY')
      || '-H'
      || (case when extract(month from (now() at time zone 'Asia/Tokyo')) <= 6 then '1' else '2' end);
$$;

-- 🔴【#697・続き740】移行: 古い形（'YYYY-MM'）の season_id を新しい形（'YYYY-H1'/'YYYY-H2'）へ
--   読み替える。**降格を起こさないため**の読み替えで、ランクやゲージには一切触らない。
--   何度流しても同じ結果になる（既に新しい形の行は正規表現に当たらない）。
update so7_ranked_players
   set season_id = substring(season_id from 1 for 4)
       || '-H'
       || (case when substring(season_id from 6 for 2)::int <= 6 then '1' else '2' end)
 where season_id ~ '^[0-9]{4}-[0-9]{2}$';

-- 【内部エンジン】1人のプレイヤーにポイント差分dを適用する。docs/ranked-spec.mdの
-- ゲージ処理（繰越・後ろから消灯=クランプ・0未満なし・シーズン中降格なし・レジェンドはLP）と
-- シーズン切替（古いシーズンなら現ランク-2・ゲージ0・LP0を1回だけ）をすべてここで確定する。
-- ★authenticatedにはgrantしない（クライアントから任意のdeltaを適用=不正を防ぐ）。上位の
--   結果反映RPC（フェーズ3）やadmin/self関数からのみ内部で呼ぶ。
create or replace function so7_ranked_apply_delta(p_user_id uuid, p_delta int)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_season text := so7_ranked_current_season();
  v_row_season text;
  v_rank smallint;
  v_gauge smallint;
  v_lp int;
  v_total int;
  v_reward int;
begin
  -- 行が無ければ現シーズンのブロンズ0で作る
  insert into so7_ranked_players (user_id, season_id, rank, gauge, legend_points, updated_at)
  values (p_user_id, v_season, 0, 0, 0, now())
  on conflict (user_id) do nothing;

  select season_id, rank, gauge, legend_points
    into v_row_season, v_rank, v_gauge, v_lp
    from so7_ranked_players where user_id = p_user_id for update;

  -- シーズン切替（古いシーズンなら現ランク-2・ゲージ0・LP0を1回だけ。何ヶ月空けても1回）
  if v_row_season is distinct from v_season then
    -- シーズン終了報酬: 降格前の現ランク（＝前シーズンの到達ランク＝ピーク）に応じた通貨を付与し、
    -- 「未受取の報酬」として記録する（クライアントがモーダルで見せてclaimでクリア）。ここは
    -- 季節が変わった最初の1回だけ実行される（以降 v_row_season=v_season で再入しない）ので冪等。
    v_reward := so7_ranked_season_reward(v_rank);
    if v_reward > 0 then
      insert into so7_user_currency (user_id, balance, updated_at)
        values (p_user_id, v_reward, now())
        on conflict (user_id) do update
          set balance = so7_user_currency.balance + v_reward, updated_at = now();
    end if;
    update so7_ranked_players
      set pending_reward_season = v_row_season,
          pending_reward_rank = v_rank,
          pending_reward_amount = v_reward
      where user_id = p_user_id;

    v_rank := greatest(0, v_rank - 2);
    v_gauge := 0;
    v_lp := 0;
    v_row_season := v_season;
  end if;

  if v_rank >= 6 then
    -- レジェンド: 以降はLPを積む・0未満にはしない
    v_lp := greatest(0, v_lp + p_delta);
  else
    v_total := v_gauge + p_delta;
    if v_total < 0 then
      v_total := 0;  -- 現ランク0未満なし・シーズン中降格なし
    end if;
    while v_total >= 7 and v_rank < 6 loop
      v_total := v_total - 7;  -- 7超過分を次ランクへ繰越
      v_rank := v_rank + 1;
    end loop;
    if v_rank >= 6 then
      v_lp := v_total;  -- 昇格でレジェンド入り→繰越をLPの初期値にする
      v_gauge := 0;
    else
      v_gauge := v_total;  -- 0..6
    end if;
  end if;

  update so7_ranked_players
    set season_id = v_row_season, rank = v_rank, gauge = v_gauge,
        legend_points = v_lp, updated_at = now()
    where user_id = p_user_id;
end;
$$;
-- 🔴 `from public` だけでは anon / authenticated を止められない（Supabase は新しい関数へ
--    既定でその2つの役へ EXECUTE を付けるので、public から revoke しても残る）。
--    この関数は security definer で、引数に**他人の uuid**を取る＝誰のランクでも書き換えられる。
--    クライアントから1度も呼ばれていないことを確かめたうえで、2つの役からも外す（続き862）。
--    ⚠ 内部から呼ぶ so7_ranked_get_self / _admin_apply_delta / _report_result はどれも
--      security definer なので、所有者の権限で動き、この revoke の影響を受けない。
revoke execute on function so7_ranked_apply_delta(uuid, int) from public;
revoke execute on function so7_ranked_apply_delta(uuid, int) from anon, authenticated;
-- ★authenticatedへのgrantはしない（内部専用）

-- 呼び出し元自身の現シーズンのランクを取得する（表示用）。行が無い/シーズンが古い時だけ
-- apply_delta(0)で作成/シーズン切替を反映し、それ以外は純粋なselect。
-- 返り値の列を増やした（pending_reward_*）ため、create or replace では型変更できない。
-- 既存関数を先に drop してから作り直す（再実行安全: 存在しなければ何もしない）。
drop function if exists so7_ranked_get_self();
create or replace function so7_ranked_get_self()
returns table(season_id text, rank smallint, gauge smallint, legend_points int,
  pending_reward_season text, pending_reward_rank smallint, pending_reward_amount int)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_season text := so7_ranked_current_season();
  v_row_season text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select p.season_id into v_row_season from so7_ranked_players p where p.user_id = v_uid;
  if v_row_season is null or v_row_season is distinct from v_season then
    perform so7_ranked_apply_delta(v_uid, 0);  -- ポイント変化なし・作成/シーズン切替（＋シーズン終了報酬）だけ反映
  end if;
  return query
    select p.season_id, p.rank, p.gauge, p.legend_points,
           p.pending_reward_season, p.pending_reward_rank, p.pending_reward_amount
      from so7_ranked_players p where p.user_id = v_uid;
end;
$$;
revoke execute on function so7_ranked_get_self() from public;
grant execute on function so7_ranked_get_self() to authenticated;

-- シーズン終了報酬の「未受取」記録をクリアする（クライアントがモーダルを表示し終えた後に呼ぶ）。
-- 通貨自体はシーズン切替時に付与済みなので、これは「モーダルを1回だけ見せる」ための消し込み。
create or replace function so7_ranked_claim_reward()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  update so7_ranked_players
    set pending_reward_season = null, pending_reward_rank = null, pending_reward_amount = null
    where user_id = v_uid;
end;
$$;
revoke execute on function so7_ranked_claim_reward() from public;
grant execute on function so7_ranked_claim_reward() to authenticated;

-- 【管理者専用】任意のプレイヤーにポイント差分を適用する（動作検証・手動補正用）。
-- so7_admin_grant_currencyと同じく、関数内部でメールを直接チェックして本当に制限する。
-- ★重要: このメールアドレスが実際の管理者アカウントと一致しているか確認すること。
create or replace function so7_ranked_admin_apply_delta(p_target uuid, p_delta int)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := auth.jwt() ->> 'email';
begin
  if v_uid is null or (v_email is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and v_email is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  perform so7_ranked_apply_delta(p_target, p_delta);
end;
$$;
revoke execute on function so7_ranked_admin_apply_delta(uuid, int) from public;
-- 🔴 ここは anon / authenticated から外さない。すぐ下の grant が意図（管理者用RPC）で、
--    関数の中でメールを検めている。外すと管理者の手動補正が使えなくなる（続き862）。
grant execute on function so7_ranked_admin_apply_delta(uuid, int) to authenticated;

-- 【検算用メモ（SQL Editorで手動実行して確認できる）】
-- SQL Editorはpostgres/service_roleで動くためauth.uid()/auth.jwt()が無い。内部エンジン
-- so7_ranked_apply_deltaを直接呼んで検算する（本番はクライアントがget_self/上位RPC経由で使う）。
-- 自分のuser_idは: select id, email from auth.users where email = 'あなたのメール';
--
--   -- 仕様の例（ゴールド5pt → 4人戦1位+4 → プラチナ・ゲージ2）を再現:
--   select so7_ranked_apply_delta('<あなたのuuid>', 19);  -- 0pt→ ゴールド(rank2) ゲージ5
--   select so7_ranked_apply_delta('<あなたのuuid>', 4);   -- +4 → プラチナ(rank3) ゲージ2
--   select rank, gauge, legend_points from so7_ranked_players where user_id = '<あなたのuuid>';
--     -- 期待: rank=3, gauge=2, legend_points=0
--
--   -- マイナスで降格しない・0未満にならないことの確認:
--   select so7_ranked_apply_delta('<あなたのuuid>', -100);
--   select rank, gauge from so7_ranked_players where user_id = '<あなたのuuid>';
--     -- 期待: rank=3のまま, gauge=0
--
--   -- 検証が済んだら消してよい: delete from so7_ranked_players where user_id = '<あなたのuuid>';

-- ============================================================================
-- ランク戦フェーズ2: マッチメイキング（待機キュー＋原子的ペアリング＋レディチェック）
-- ============================================================================
-- 2026-08-16、docs/ranked-spec.md参照。専用サーバーは無いのでポーリング方式の待機キュー。
-- 低母数対策の核＝レディチェック：マッチ成立＝即開始にせず、両者が「対戦開始」を押して
-- 初めてランク対局を作成する（AFKで即敗北を防ぐ）。書き込みは全部SECURITY DEFINERのRPC経由。

-- ランク対局の印。クライアントはこれを見て自動処理・タイマーを強制ONし、終了時にレート反映
-- （フェーズ3）する。合言葉フレンド戦もこの印を使う。公開ロビー一覧には出さない。
alter table so7_games add column if not exists is_ranked boolean not null default false;

-- 部屋一覧からランク対局を除外（ランクのキュー戦・合言葉戦は独自の入場経路を持つため、
-- 公開の「参加できる部屋」には出さない）。列を変えないのでcreate or replaceで安全。
-- 🔴【続き739】`create or replace view` は**列を減らせない**（cannot drop columns from view）。
--   このビューはファイル内で何度か定義し直しているので、**毎回 drop してから作る**。
--   ビューはデータを持たない別名なので、落として作り直して安全（権限は下で付け直す）。
drop view if exists so7_games_list;
create or replace view so7_games_list as
select
  g.id, g.name, g.status, g.created_at,
  (p.game_id is not null) as has_password,
  (select count(*) from so7_game_seats s where s.game_id = g.id) as member_count
from so7_games g
left join so7_game_passwords p on p.game_id = g.id
where g.status = 'open' and not g.is_ranked;

-- 待機中プレイヤー。RLSは有効化するがポリシーを付与しない（デフォルト拒否）＝直接読み書き
-- 不可、下のRPC経由のみ。deckはこの対局で使う解決済みデッキ（席へ引き継ぐ）。
create table if not exists so7_ranked_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  deck jsonb,
  enqueued_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  status text not null default 'waiting',   -- 'waiting' | 'matched'
  match_id uuid                             -- 組まれたグループID（matched時）
);
-- 希望人数（2/3/4）。同じ party_size 同士だけがマッチする（続き190で追加）。
alter table so7_ranked_queue add column if not exists party_size int not null default 2;
alter table so7_ranked_queue enable row level security;

-- レディチェック待ちのグループ（2〜4人）。同じくRLSポリシー無し（RPC経由のみ）。
-- 段階的フィル（ユーザー提案2026-08-17「2人マッチしたら20秒3人目を待つ…」）に対応するため、
-- forming（まだ人を集めている）→ locked（締め切り or 4人でレディチェック開始）の状態を持つ。
-- pending は短命なエフェメラルなので drop&recreate で安全（再実行安全）。
drop table if exists so7_ranked_pending_match cascade;
create table so7_ranked_pending_match (
  id uuid primary key default gen_random_uuid(),
  players uuid[] not null,                  -- 集まった2〜4人の user_id
  ready uuid[] not null default '{}',       -- ready を押した user_id
  size int not null,                        -- 現在の人数（参考。判定は array_length(players) を使う）
  grow_deadline timestamptz not null default now(),  -- この時刻までに人が増えなければロックする
  locked boolean not null default false,    -- レディチェック開始済み（人集め終了）
  locked_at timestamptz,                    -- ロックした時刻（レディチェックの締め切りをここから測る）
  created_at timestamptz not null default now(),
  game_id text                             -- 全員ready後に作られた対局ID
);
alter table so7_ranked_pending_match enable row level security;

-- キューに 'waiting' で登録（再登録は待機状態にリセット）。p_size=希望人数(2/3/4)。
-- 引数が増えたため旧 (jsonb) は drop してから (jsonb,int) を作る。
drop function if exists so7_ranked_enqueue(jsonb);
create or replace function so7_ranked_enqueue(p_deck jsonb, p_size int default 2)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_size int := greatest(2, least(4, coalesce(p_size, 2)));
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  insert into so7_ranked_queue (user_id, deck, party_size, enqueued_at, last_seen, status, match_id)
  values (v_uid, p_deck, v_size, now(), now(), 'waiting', null)
  on conflict (user_id) do update
    set deck = excluded.deck, party_size = v_size, enqueued_at = now(), last_seen = now(),
        status = 'waiting', match_id = null;
end;
$$;
revoke execute on function so7_ranked_enqueue(jsonb, int) from public;
grant execute on function so7_ranked_enqueue(jsonb, int) to authenticated;

-- ランク対局（so7_games＋各自の席）を作る内部ヘルパー。全員ready(so7_ranked_ready)と、
-- レディチェック締め切りで押した人だけで開始する(so7_ranked_pollの2-2)の両方から呼ぶ。
-- SECURITY DEFINER 同士の内部呼び出し専用（authenticated へは grant しない＝クライアントから
-- 直接叩けない。呼び出し元の DEFINER 権限で実行される）。
-- ============================================================================
-- 【続き861】ランク戦のエディション投票（ユーザー判断「投票は事前にマイページから
--   決めておけるようにしよう！第一候補第二候補など重味付けで複数選べるといいかも！」）
--
-- 🔴 なぜ事前なのか: レディチェックの窓は **62秒しかなく**（下の so7_ranked_poll の
--   locked_at から62秒で締め切り、押さなかった人はキューから外れる）、そこに投票を
--   入れると考える時間が無い。⇒ **待っている間に決めておく**形にして、窓は1行も触らない。
--
-- 🔴 希望は so7_user_profiles.extra_prefs の 'rankedEditionVotes'（**順番付きの配列**）。
--   列を増やさない（extra_prefs は汎用の設定置き場＝SQLの追加が要らない仕組み）。
--   いまクライアントは1件だけ入れるが、**将来 第一候補・第二候補… に増やしても
--   サーバーは直さなくてよい**ように、最初から重み付けで数える（1位3・2位2・3位1）。
-- ============================================================================
alter table so7_games add column if not exists ranked_card_set text;

-- 🔴 **投票の選択肢になるのはここに在る版だけ。**
--   ⚠ **公開されている版だけ**を書く——管理者だけのテスト用セットを書くと、
--     1人の管理者の票で**みんなのランク戦が未公開の版になる**。
--   ⚠ 版を公開したら、**ここに1つ足すだけ**で投票が働き出す（他は直さなくてよい）。
--   いまは公開済みがリメイクだけなので1件＝投票は常にリメイクに決まる（＝今までと同じ）。
create or replace function so7_ranked_vote_sets()
returns text[]
language sql
immutable
as $$
  select array['remake']::text[];
$$;
grant execute on function so7_ranked_vote_sets() to authenticated;

-- 集まった人の希望から1つ選ぶ。**票が多いほど選ばれやすい**（票を1行ずつに展開して
-- ランダムに1つ取る＝それ自体が重み付き抽選）。
--   ⚠ 希望が配列でない・空・知らない版しか無い等、**何が起きても 'remake' に落ちる**。
--     ここはランク戦が始まる道の上なので、**失敗しても対局が作れなくならない**ことが最優先。
create or replace function so7_ranked_decide_card_set(p_players uuid[])
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_set text;
begin
  select e.v into v_set
  from so7_user_profiles p,
       lateral jsonb_array_elements_text(
         case when jsonb_typeof(p.extra_prefs -> 'rankedEditionVotes') = 'array'
              then p.extra_prefs -> 'rankedEditionVotes'
              else '[]'::jsonb end
       ) with ordinality as e(v, ord),
       -- 1位は3行・2位は2行・3位以降は1行ぶん（＝重み付け）。
       lateral generate_series(1, greatest(1, 4 - e.ord::int)) as g(i)
  where p.user_id = any(p_players)
    and e.v = any(so7_ranked_vote_sets())
  order by random()
  limit 1;
  return coalesce(v_set, 'remake');
exception when others then
  return 'remake';
end;
$$;
-- ⚠ 理由は so7_ranked_apply_delta の所に書いた（続き862）。
revoke execute on function so7_ranked_decide_card_set(uuid[]) from public;
revoke execute on function so7_ranked_decide_card_set(uuid[]) from anon, authenticated;
create or replace function so7_ranked_create_game(p_players uuid[])
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_game text;
  v_p uuid; v_deck jsonb; v_prof record;
  v_set text := 'remake';
begin
  v_game := 'r_' || replace(gen_random_uuid()::text, '-', '');
  -- 🔴【続き861】投票で決めたセット。**ここで転んでも対局は作る**（落ちる先は 'remake'）
  --   ——ランク戦が始まる道の上なので、決め方の不具合で対局が作れなくなってはいけない。
  begin
    v_set := coalesce(so7_ranked_decide_card_set(p_players), 'remake');
  exception when others then
    v_set := 'remake';
  end;
  insert into so7_games (id, name, status, is_ranked, my_deck_mode, timer_config, ranked_card_set)
  values (v_game, 'ランク戦', 'open', true, true,
          '{"enabled": true, "pseudoCpuModeEnabled": false}'::jsonb, v_set);
  foreach v_p in array p_players
  loop
    select display_name, avatar, piece_skin_index, pet_index into v_prof
      from so7_user_profiles where user_id = v_p;
    select deck into v_deck from so7_ranked_queue where user_id = v_p;
    insert into so7_game_seats
      (game_id, user_id, display_name, avatar, piece_skin_index, pet_index, selected_deck)
    values
      (v_game, v_p, v_prof.display_name, v_prof.avatar,
       coalesce(v_prof.piece_skin_index, 0), v_prof.pet_index, v_deck);
  end loop;
  return v_game;
end;
$$;
-- ⚠ 理由は so7_ranked_apply_delta の所に書いた（続き862）。
revoke execute on function so7_ranked_create_game(uuid[]) from public;
revoke execute on function so7_ranked_create_game(uuid[]) from anon, authenticated;

-- 待機中に数秒ごとに呼ぶ。①ハートビート ②掃除 ③グループ成立試行 ④自分の状態＋待機人数を返す。
-- #variable_conflict use_column: OUT列名(match_id/game_id等)と同名のテーブル列を、SQL内では
-- 列として解決させる（あいまいさ回避）。OUT列への代入は := で明示的に行う。
-- 返り値: opponents = 自分以外の参加者の配列（[{user_id,name,avatar,rank}]）、size = 目標人数。
drop function if exists so7_ranked_poll();
create or replace function so7_ranked_poll()
returns table(
  state text, match_id uuid, game_id text, waiting_count int,
  size int, grow_seconds int, opponents jsonb
)
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_match uuid;
  v_ids uuid[] := '{}';
  v_new uuid;
  v_gid uuid;
  v_gplayers uuid[];
  r record;
  v_players uuid[]; v_ready uuid[]; v_locked boolean; v_deadline timestamptz; v_game text; v_p uuid;
  v_opps jsonb := '[]'::jsonb;
  v_prof record; v_rank smallint;
  v_newgame text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  -- (1) ハートビート
  update so7_ranked_queue set last_seen = now() where user_id = v_uid;

  -- (2-1) 離脱者（待機中でハートビートが古い）を削除
  delete from so7_ranked_queue
    where status = 'waiting' and last_seen < now() - interval '25 seconds';

  -- (2-2) レディチェック締め切り（ロック後62秒＝クライアント表示60秒の直後）。ユーザー要望
  --       2026-08-18「4人集まって2人しか対戦開始を押さなくても、押した人だけで対局はすべき」。
  --       締め切り時点で ready が2人以上いれば、押した人だけで対局を開始する（押さなかった人は
  --       AFKでキューから外す・ペナルティなし・レート変動なし）。1人以下なら従来通り解散
  --       （ready済み1人は待機に戻す）。※forming（未ロック）は grow_deadline でロックされるので、
  --       ここは locked=true のグループだけを対象にする。締め切りは locked_at から測る。
  for r in
    select * from so7_ranked_pending_match
    where locked and game_id is null and locked_at is not null and locked_at < now() - interval '62 seconds'
    for update skip locked
  loop
    if coalesce(array_length(r.ready, 1), 0) >= 2 then
      -- 押した人（ready）だけで対局を開始。押さなかった人はキューから外す。
      v_newgame := so7_ranked_create_game(r.ready);
      update so7_ranked_pending_match set game_id = v_newgame, players = r.ready where id = r.id;
      foreach v_p in array r.players loop
        if not (v_p = any(r.ready)) then
          delete from so7_ranked_queue where user_id = v_p;
        end if;
      end loop;
    else
      -- ready が2人未満（0/1）→ 解散。ready済み(1人)は待機に戻す、残りは外す。
      foreach v_p in array r.players loop
        if v_p = any(r.ready) then
          update so7_ranked_queue set status='waiting', match_id=null where user_id=v_p;
        else
          delete from so7_ranked_queue where user_id=v_p;
        end if;
      end loop;
      delete from so7_ranked_pending_match where id=r.id;
    end if;
  end loop;

  -- (2-3) 対局作成済みの古いグループ（クライアントが入場済みのはず）を後始末
  for r in
    select id, players from so7_ranked_pending_match
    where game_id is not null and created_at < now() - interval '3 minutes'
  loop
    delete from so7_ranked_queue q
      where q.user_id = any(r.players) and q.status='matched' and q.match_id=r.id;
    delete from so7_ranked_pending_match where id=r.id;
  end loop;

  -- (3) 段階的フィル。自分が waiting なら:
  --   (a) まだ人集め中(forming=未ロック・4人未満)のグループがあればそこに参加し、集合締め切りを延長する
  --       （＝新しい人が入るたびに「あと20秒」次の人を待つ、というユーザー提案の挙動）。
  --   (b) 無ければ、待機中の最古2人（自分含む）で新しいグループを作る。
  select status into v_status from so7_ranked_queue where user_id = v_uid;
  if v_status = 'waiting' then
    select id, players into v_gid, v_gplayers
      from so7_ranked_pending_match
      where not locked and game_id is null and coalesce(array_length(players, 1), 0) < 4
      order by created_at
      limit 1
      for update skip locked;
    if v_gid is not null then
      update so7_ranked_pending_match
        set players = array_append(players, v_uid),
            size = coalesce(array_length(players, 1), 0) + 1,
            grow_deadline = now() + interval '20 seconds'
        where id = v_gid;
      update so7_ranked_queue set status='matched', match_id=v_gid where user_id = v_uid;
    else
      for r in
        select user_id from so7_ranked_queue
        where status='waiting' and last_seen > now() - interval '25 seconds'
        order by enqueued_at
        limit 2
        for update skip locked
      loop
        v_ids := array_append(v_ids, r.user_id);
      end loop;
      if array_length(v_ids, 1) = 2 then
        v_new := gen_random_uuid();
        insert into so7_ranked_pending_match (id, players, ready, size, grow_deadline, locked, created_at)
        values (v_new, v_ids, '{}', 2, now() + interval '20 seconds', false, now());
        update so7_ranked_queue set status='matched', match_id=v_new where user_id = any(v_ids);
      end if;
    end if;
  end if;

  -- 集合締め切り経過 or 4人 で forming グループをロック（＝レディチェック開始）。
  -- locked_at をロック時刻として記録し、(2-2)のレディチェック締め切りをここから測る。
  update so7_ranked_pending_match
    set locked = true, locked_at = now()
    where not locked and game_id is null
      and (coalesce(array_length(players, 1), 0) >= 4 or now() > grow_deadline);

  -- (4) 自分の状態を組み立てて返す
  select status, match_id into v_status, v_match from so7_ranked_queue where user_id = v_uid;

  if v_status is null then
    state := 'none';
  elsif v_status = 'waiting' then
    state := 'waiting';
  elsif v_status = 'matched' then
    select players, ready, locked, grow_deadline, game_id
      into v_players, v_ready, v_locked, v_deadline, v_game
      from so7_ranked_pending_match where id = v_match;
    if v_players is null then
      -- グループが解散済みなのに自分のrowがmatchedのまま（レース）→ waitingに戻す
      update so7_ranked_queue set status='waiting', match_id=null where user_id=v_uid;
      state := 'waiting';
    else
      if v_game is not null then
        state := 'ingame';
      elsif v_locked then
        state := 'matched';   -- レディチェック（人集め終了）
      else
        state := 'forming';   -- まだ人集め中（あと grow_seconds 秒）
      end if;
      match_id := v_match;
      game_id := v_game;
      size := coalesce(array_length(v_players, 1), 0);
      grow_seconds := greatest(0, ceil(extract(epoch from (v_deadline - now())))::int);
      -- 自分以外の参加者を配列で返す（集合中/レディチェックで全員のアバター・名前・ランクを見せる）。
      foreach v_p in array v_players loop
        if v_p <> v_uid then
          select display_name, avatar into v_prof from so7_user_profiles where user_id = v_p;
          select rank into v_rank from so7_ranked_players where user_id = v_p;
          v_opps := v_opps || jsonb_build_object(
            'user_id', v_p,
            'name', coalesce(v_prof.display_name, ''),
            'avatar', coalesce(v_prof.avatar, ''),
            'rank', coalesce(v_rank, 0)
          );
        end if;
      end loop;
      opponents := v_opps;
    end if;
  end if;

  waiting_count := (select count(*) from so7_ranked_queue
                    where status='waiting' and last_seen > now() - interval '25 seconds');
  return next;
end;
$$;
revoke execute on function so7_ranked_poll() from public;
grant execute on function so7_ranked_poll() to authenticated;

-- 自分の ready を立てる。全員 ready になった瞬間にランク対局（so7_games＋N席、各自のデッキを
-- 席へ）を原子的に作成し game_id を書き込む（戻り値＝game_id、まだ相手待ちならnull）。
create or replace function so7_ranked_ready(p_match_id uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_players uuid[]; v_ready uuid[]; v_locked boolean; v_game text;
  v_p uuid; v_deck jsonb;
  v_prof record;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select players, ready, locked, game_id into v_players, v_ready, v_locked, v_game
    from so7_ranked_pending_match where id = p_match_id for update;
  if v_players is null then raise exception 'match_not_found'; end if;
  if not (v_uid = any(v_players)) then raise exception 'not_in_match'; end if;
  if v_game is not null then return v_game; end if;  -- 既に作成済み（冪等）
  if not v_locked then return null; end if;  -- まだ人集め中（レディチェック未開始）

  if not (v_uid = any(v_ready)) then
    v_ready := array_append(v_ready, v_uid);
    update so7_ranked_pending_match set ready = v_ready where id = p_match_id;
  end if;

  -- 全員 ready（ready 配列が players を網羅＝現在の人数と一致）になったら対局を作る。
  -- 段階的フィルで size 列が実際の人数とズレ得るため、判定は array_length(players) を使う。
  if array_length(v_ready, 1) = array_length(v_players, 1) then
    v_game := so7_ranked_create_game(v_players);
    update so7_ranked_pending_match set game_id = v_game where id = p_match_id;
    return v_game;
  end if;
  return null;
end;
$$;
revoke execute on function so7_ranked_ready(uuid) from public;
grant execute on function so7_ranked_ready(uuid) to authenticated;

-- キャンセル（キューを抜ける／グループ解散）。対局作成前のキャンセルなら他の参加者を待機に戻す。
create or replace function so7_ranked_leave()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_match uuid;
  v_players uuid[]; v_remaining uuid[]; v_locked boolean; v_game text; v_p uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select match_id into v_match from so7_ranked_queue where user_id = v_uid;
  if v_match is not null then
    select players, locked, game_id into v_players, v_locked, v_game
      from so7_ranked_pending_match where id = v_match for update;
    if v_players is not null and v_game is null then
      v_remaining := array_remove(v_players, v_uid);
      if not v_locked and coalesce(array_length(v_remaining, 1), 0) >= 2 then
        -- まだ人集め中(forming)で、自分が抜けても2人以上残る → グループは残し、自分だけ抜ける。
        update so7_ranked_pending_match
          set players = v_remaining, size = array_length(v_remaining, 1),
              ready = array_remove(ready, v_uid)
          where id = v_match;
      else
        -- ロック済み or 残り1人以下 → グループ解散・自分以外は待機に戻す
        foreach v_p in array v_players loop
          if v_p <> v_uid then
            update so7_ranked_queue set status='waiting', match_id=null where user_id = v_p;
          end if;
        end loop;
        delete from so7_ranked_pending_match where id = v_match;
      end if;
    end if;
    -- game_idが既にある（対局作成済み）＝入場後のクリーンな離脱なら、他の参加者/グループは触らない
  end if;
  delete from so7_ranked_queue where user_id = v_uid;
end;
$$;
revoke execute on function so7_ranked_leave() from public;
grant execute on function so7_ranked_leave() to authenticated;

-- ============================================================================
-- ランク戦フェーズ3: 対戦結果からのレート反映（2026-08-16、docs/ranked-spec.md参照）
-- ============================================================================
-- ランク対局が7色ロックで終わったら、勝者=1位・敗者=2位としてポイントを反映する。
-- v1の信頼モデル: 報告された勝者を信頼する（1対局1回だけ適用＝冪等、action-logで係争対応、
-- 自動処理＋タイマーで不正を抑止という既存方針）。サーバー側での勝利検証（トークンの7色
-- ロック確認）は将来のハードニング。ポイント計算・昇格・シーズン切替はフェーズ1の
-- so7_ranked_apply_delta（内部エンジン）に委ねる。

alter table so7_games add column if not exists ranked_result_applied boolean not null default false;
-- 勝者の座席（place=1）。放置敗北などで結果反映時に居なかったクライアントが、復帰時に
-- 「この対局は既に終了・自分は勝ち/負け」を判定して表示するために保存する（2026-08-18）。
alter table so7_games add column if not exists ranked_winner_seat text;

-- 順位・人数・ブースト有無からポイント（デルタ）を返す（docs/ranked-spec.md のポイント表）。
-- ブースト（ブロンズ〜ゴールド＝rank<=2）はプラス側だけ大きく、マイナスは通常と同じ。
--   2人: 1位 +3/+1、2位 −1
--   3人: 1位 +3/+1、2位 0、3位 −1
--   4人: 1位 +4/+2、2位 +2/+1、3位 −1、4位 −2
-- （各セルは boost/normal。3位・4位は boost/normal 共通）。
create or replace function so7_ranked_points(p_count int, p_place int, p_boost boolean)
returns int
language sql
immutable
as $$
  select case
    when p_count = 2 then
      case p_place when 1 then (case when p_boost then 3 else 1 end) else -1 end
    when p_count = 3 then
      case p_place when 1 then (case when p_boost then 3 else 1 end) when 2 then 0 else -1 end
    when p_count = 4 then
      case p_place
        when 1 then (case when p_boost then 4 else 2 end)
        when 2 then (case when p_boost then 2 else 1 end)
        when 3 then -1
        else -2
      end
    else 0
  end;
$$;

-- ランク対局が7色ロックで終わったら、各プレイヤーの順位に応じてポイントを反映する。
-- v1の信頼モデル: クライアントが報告する順位を信頼する（1対局1回だけ適用＝冪等、action-logで
--   係争対応、自動処理＋タイマーで不正を抑止という既存方針。全クライアント＝勝者/傍観者が呼んでも
--   ranked_result_applied で1回だけ反映）。順位はクライアントが「勝者=1位、以降はロック色数の多い順
--   （同数は同順位＝競技順位）」で決めて p_placements（{"A":1,"C":2,...} 座席→順位）で渡す。
--   ロックは常に表向き＝公開情報なので全クライアントが同じ順位を算出でき、決定的（冪等と整合）。
-- ブースト/通常は各プレイヤー自身の「対戦開始時の現ランク」（＝適用前に読む現在ランク）で判定する。
-- 戻り値は反映結果（クライアントが演出に使う）。既に適用済み/非ランクなら skipped を返す。
-- （旧2人戦専用シグネチャ (text,text) は drop してから (text,jsonb) を作り直す。2人戦は
--   placements={winner:1,loser:2} で従来と同じ結果になる＝統一。）
drop function if exists so7_ranked_report_result(text, text);
create or replace function so7_ranked_report_result(p_game_id text, p_placements jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_is_ranked boolean;
  v_applied boolean;
  v_count int;
  v_rank smallint;
  v_boost boolean;
  v_place int;
  v_delta int;
  v_results jsonb := '[]'::jsonb;
  r record;
begin
  select is_ranked, ranked_result_applied into v_is_ranked, v_applied
    from so7_games where id = p_game_id for update;
  if v_is_ranked is null then raise exception 'game_not_found'; end if;
  if not v_is_ranked then return jsonb_build_object('skipped', 'not_ranked'); end if;
  if v_applied then return jsonb_build_object('skipped', 'already_applied'); end if;

  v_count := (select count(*) from jsonb_object_keys(p_placements));
  if v_count < 2 or v_count > 4 then raise exception 'bad_player_count'; end if;

  -- 参加座席ごとに、その座席の順位＋そのプレイヤー自身の現ランク（＝ブースト判定）でデルタを適用。
  -- 各プレイヤーの行は独立なので、プレイヤー単位で「現ランクを読む→デルタ適用」で正しい
  -- （他プレイヤーへの適用は自分のランク読みに影響しない）。
  for r in select seat, user_id from so7_game_seats where game_id = p_game_id loop
    v_place := (p_placements ->> r.seat)::int;
    if v_place is null then continue; end if; -- placementsに無い座席は対象外（通常起きない）
    select rank into v_rank from so7_ranked_players where user_id = r.user_id;
    if v_rank is null then v_rank := 0; end if;
    v_boost := v_rank <= 2;
    v_delta := so7_ranked_points(v_count, v_place, v_boost);
    perform so7_ranked_apply_delta(r.user_id, v_delta);
    v_results := v_results || jsonb_build_object(
      'user', r.user_id, 'seat', r.seat, 'place', v_place, 'delta', v_delta
    );
  end loop;

  -- 勝者（place=1）の座席を保存（復帰時の勝敗表示用）。placementsから最小placeの座席を取る。
  update so7_games
    set ranked_result_applied = true,
        ranked_winner_seat = (
          select key from jsonb_each_text(p_placements)
          order by value::int asc
          limit 1
        )
    where id = p_game_id;

  return jsonb_build_object('applied', true, 'count', v_count, 'results', v_results);
end;
$$;
revoke execute on function so7_ranked_report_result(text, jsonb) from public;
grant execute on function so7_ranked_report_result(text, jsonb) to authenticated;

-- =====================================================================================
-- Web Push（続き198）: タブ/ブラウザを閉じていても届くプッシュ通知の購読情報。
-- クライアントは so7_save_push_subscription（SECURITY DEFINER）でのみ自席の subscription を
-- 保存できる。読み取りは so7-send-push Edge Function（service role）のみ（authenticated への
-- select/insert/update ポリシーは付与しない＝直接アクセス不可）。
-- =====================================================================================
create table if not exists so7_push_subscriptions (
  endpoint text primary key,                 -- デバイスのpush endpoint（一意）
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,                       -- subscription.keys.p256dh
  auth_key text not null,                     -- subscription.keys.auth（列名は auth スキーマと紛らわしいので auth_key）
  updated_at timestamptz not null default now()
);
create index if not exists so7_push_subscriptions_user_idx on so7_push_subscriptions(user_id);
alter table so7_push_subscriptions enable row level security;
-- authenticated への RLS ポリシーは付与しない（＝直接の select/insert/update/delete は拒否）。

-- 自席の push subscription を保存（upsert）。同じ endpoint（同じデバイス）は鍵を更新し、別ユーザーが
-- 同じデバイスで購読した時は所有者（user_id）を新ユーザーに付け替える。
create or replace function so7_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_endpoint is null or length(p_endpoint) = 0 then return; end if;
  insert into so7_push_subscriptions (endpoint, user_id, p256dh, auth_key, updated_at)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth_key = excluded.auth_key,
        updated_at = now();
end;
$$;
revoke execute on function so7_save_push_subscription(text, text, text) from public;
grant execute on function so7_save_push_subscription(text, text, text) to authenticated;

-- 表示言語（ja/en）。ユーザー要望「言語設定は端末ではなくアカウントに記録した方が良い」。
-- 他の設定列（sound_volume_bgm等）と違い、大きなloadMyPreferencesのSELECTには混ぜず
-- （1列でも未存在だと全設定の読み込みが丸ごと失敗する既知の落とし穴のため）、online.jsの
-- fetchMyLang()という独立クエリで安全に読む。保存はsaveMyPreference({lang})の独立UPDATE。
alter table so7_user_profiles add column if not exists lang text;

-- ユーザー要望2026-08-28（続き312）「戦績システムで、個別の不具合報告件数も記録してもいいかも」。
-- so7_bug_reports は SELECT ポリシーを一切作っていない（＝本文・ログは管理者しか読めない）ので、
-- **件数だけ**を返す集計関数を用意する。返すのは user_id と件数のみで、本文・アクションログ・
-- コンソールログ・コンテキストは一切返さない。戦績管理システム（姉妹サイト）が
-- 「このプレイヤーは何件報告してくれたか」をプレイヤー一覧に出すために使う。
create or replace function so7_get_bug_report_counts()
returns table (
  user_id uuid,
  report_count int
)
language sql
security definer
set search_path = public, extensions
as $$
  select b.user_id, count(*)::int as report_count
  from so7_bug_reports b
  where b.user_id is not null
  group by b.user_id;
$$;
revoke execute on function so7_get_bug_report_counts() from public;
grant execute on function so7_get_bug_report_counts() to authenticated;


-- ---------------------------------------------------------------------------
-- 追加(2026-08-29): 不具合報告にスクリーンショットを添付できるようにする（ユーザー要望）。
-- 画像は Storage の bug-shots バケットへ入れ、URL だけを so7_bug_reports.context の JSON に
-- 持たせる（テーブルの列は増やさない）。読み取りは公開（URLを知っている人だけが見られる。
-- ファイル名にランダムな時刻を含めるので総当たりは現実的でない）。書き込みはログイン中の
-- 本人が自分のフォルダ（user_id/）へだけ、に限定する。
-- ※ このSQLを実行するまでは、画像の添付だけが失敗する（本文・ログの送信は今まで通り成功する）。
-- 【ファイル全体を貼って実行する時のための保険】storage.buckets への書き込みは、プロジェクトに
-- よっては権限が足りずエラーになることがある。SQL Editorは1つでもエラーが出るとそこで止まり、
-- **それ以降の定義（このファイル末尾の修正など）が反映されない**ため、ここだけは失敗しても
-- 続行できるように包んでおく（バケットが作られなければ、不具合報告の画像添付だけが効かない）。
do $bucket$
begin
  insert into storage.buckets (id, name, public)
  values ('bug-shots', 'bug-shots', true)
  on conflict (id) do update set public = true;
exception when others then
  raise notice 'bug-shots バケットの作成をスキップしました: %', sqlerrm;
end
$bucket$;

-- 上と同じ理由（権限が足りない時にファイル全体の実行が止まらないように）で、
-- storage のポリシーも失敗を許容する形にしておく。
do $bucketpol$
begin
  drop policy if exists "bug_shots_read" on storage.objects;
  create policy "bug_shots_read" on storage.objects
    for select using (bucket_id = 'bug-shots');
  drop policy if exists "bug_shots_insert_own" on storage.objects;
  create policy "bug_shots_insert_own" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'bug-shots' and (storage.foldername(name))[1] = auth.uid()::text);
exception when others then
  raise notice 'bug-shots のポリシー設定をスキップしました: %', sqlerrm;
end
$bucketpol$;

-- ---------------------------------------------------------------------------
-- 追加(2026-09-02): 全員へのお知らせ（ユーザー要望「テスターに連絡したい」）。
-- 管理者が管理者ダッシュボードから投稿し、プレイヤーがホーム画面を開いた時に一度だけ
-- モーダルで表示する（既読はその端末のlocalStorageで管理するので、ここには持たない）。
-- 読み取りは authenticated（ゲストログインも含む＝アプリで遊んでいる人は全員読める）。
-- 書き込み・編集・削除は管理者のメールアドレスだけ（so7_get_admin_* と同じ判定）。
-- ※ このSQLを実行するまで、お知らせの取得は静かに失敗する（アプリは今まで通り動く）。
create table if not exists so7_announcements (
  id bigserial primary key,
  title text not null,
  body text not null,
  published boolean not null default true,
  -- 掲載期間（ユーザー要望2026-09-02「お知らせに期間を設定できるようにしたい。その期間を
  -- 過ぎていたら初めて開いた人にも通知は行かない」）。null は「制限なし」。
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
-- 既に so7_announcements を作った後にこの2列を足す場合（後から実行しても安全）:
alter table so7_announcements add column if not exists starts_at timestamptz;
alter table so7_announcements add column if not exists ends_at timestamptz;
alter table so7_announcements enable row level security;

drop policy if exists "so7_announcements_select" on so7_announcements;
create policy "so7_announcements_select" on so7_announcements
  for select to authenticated using (true);

drop policy if exists "so7_announcements_admin_insert" on so7_announcements;
create policy "so7_announcements_admin_insert" on so7_announcements
  for insert to authenticated
  with check ((auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com', 'shogoshogo0929@gmail.com'));

drop policy if exists "so7_announcements_admin_update" on so7_announcements;
create policy "so7_announcements_admin_update" on so7_announcements
  for update to authenticated
  using ((auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com', 'shogoshogo0929@gmail.com'))
  with check ((auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com', 'shogoshogo0929@gmail.com'));

drop policy if exists "so7_announcements_admin_delete" on so7_announcements;
create policy "so7_announcements_admin_delete" on so7_announcements
  for delete to authenticated
  using ((auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com', 'shogoshogo0929@gmail.com'));

-- ── 追加(2026-09-03): 不具合報告に「対処済み」を付けられるようにする（ユーザー要望） ──────
-- 列(resolved)は最初から存在するが、値を書き換える手段が無かった（so7_bug_reports には
-- SELECT/UPDATE ポリシーを一切作っていない＝直接は読み書きできない設計のため）。
-- 読みと同じ方式で「管理者のメールで呼ばれた時だけ更新する」SECURITY DEFINER 関数を足す。
-- 戻り値は実際に更新された件数（0なら権限が無い＝静かに失敗していないか呼び出し側で分かる。
-- 姉妹リポジトリでRLSのUPDATEポリシー欠落を「エラー無し・0件」で踏んだ教訓）。
create or replace function so7_set_bug_report_resolved(p_id bigint, p_resolved boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if (auth.jwt() ->> 'email') not in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com') then
    return 0;
  end if;
  update so7_bug_reports set resolved = coalesce(p_resolved, false) where id = p_id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function so7_set_bug_report_resolved(bigint, boolean) from public;
grant execute on function so7_set_bug_report_resolved(bigint, boolean) to authenticated;

-- ============================================================================
-- 追加(2026-09-04): 管理者ダッシュボードの改善（ユーザー要望）
--   ①「すべて対処済みにする」ボタン用の一括更新RPC
--   ② ログイン履歴に「通算ログイン回数・初ログイン日・今月のログイン回数」を併記
--   ③ 登録ユーザー一覧で「表示名未設定＝ゲスト（お試し）アカウント」を隠せるようにする
-- 戻り値の列を増やすため、②③は drop してから作り直す（create or replace では列を変えられない）。
-- ============================================================================

-- ① 不具合報告をすべて対処済みにする（管理者のみ）。更新した件数を返す。
create or replace function so7_resolve_all_bug_reports()
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  n int;
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  update so7_bug_reports set resolved = true where resolved is distinct from true;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function so7_resolve_all_bug_reports() from public;
grant execute on function so7_resolve_all_bug_reports() to authenticated;

-- ② ログイン履歴に、その行のユーザーの「通算ログイン回数・初ログイン日・今月のログイン回数」を併記する。
drop function if exists so7_get_admin_visit_log(int, int);
create or replace function so7_get_admin_visit_log(p_limit int default 200, p_offset int default 0)
returns table (
  created_at timestamptz,
  user_id uuid,
  email text,
  display_name text,
  total_logins bigint,
  first_login_at timestamptz,
  month_logins bigint
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    with agg as (
      select
        v.user_id as uid,
        count(*) as total,
        min(v.created_at) as first_at,
        count(*) filter (where v.created_at >= date_trunc('month', now())) as this_month
      from so7_visit_log v
      where v.user_id is not null
      group by v.user_id
    )
    select v.created_at, v.user_id, u.email, p.display_name,
           coalesce(a.total, 0), a.first_at, coalesce(a.this_month, 0)
    from so7_visit_log v
    left join auth.users u on u.id = v.user_id
    left join so7_user_profiles p on p.user_id = v.user_id
    left join agg a on a.uid = v.user_id
    order by v.created_at desc
    limit p_limit offset p_offset;
end;
$$;
revoke execute on function so7_get_admin_visit_log(int, int) from public;
grant execute on function so7_get_admin_visit_log(int, int) to authenticated;

-- ③ 登録ユーザー一覧に「ゲスト（匿名ログイン）かどうか」を足す。ダッシュボード側で
--    既定では隠す（スモークテストやお試しで作られる使い捨てアカウントが大量に並ぶため）。
drop function if exists so7_get_admin_user_list();
create or replace function so7_get_admin_user_list()
returns table (
  user_id uuid,
  email text,
  display_name text,
  created_at timestamptz,
  last_seen_at timestamptz,
  is_guest boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    select u.id, u.email, p.display_name, u.created_at, p.last_seen_at,
           -- 匿名ログイン（ゲスト）か。auth.users.is_anonymous を第一の根拠にし、
           -- 無い場合は本人が書いた so7_user_profiles.is_guest、それも無ければ
           -- 「メールアドレスが無い＝ゲスト」で判定する。
           coalesce(u.is_anonymous, p.is_guest, u.email is null) as is_guest
    from auth.users u
    left join so7_user_profiles p on p.user_id = u.id
    order by u.created_at desc;
end;
$$;
revoke execute on function so7_get_admin_user_list() from public;
grant execute on function so7_get_admin_user_list() to authenticated;

-- ============================================================================
-- 追加(2026-09-04): フレンド機能（ユーザー要望）
--   ・申請は「一度対戦した相手」に対してだけ出す想定（クライアント側の導線で担保する）。
--   ・1組につき1行。user_a < user_b の順に正規化して入れる（同じ2人の行が2つできないように）。
--   ・status: 'pending'（申請中）/ 'accepted'（成立）/ 'declined'（断られた）。
--     断ったことは相手に伝えない——クライアントは自分が requested_by の時、declined を
--     「まだ返事がない」と区別せず単に「申請済み」として扱い、再申請の導線も出さない。
--   ・相手の表示名・アバター・最終アクセス（＝今アプリを開いているか）は so7_user_profiles に
--     あるが、そのRLSは「自分の行だけ」なので普通には読めない（2026-09-04のゲスト誤登録の
--     原因と同じ制限）。フレンドの分だけまとめて返す専用の関数を用意する。
-- ============================================================================

create table if not exists so7_friendships (
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending',
  requested_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
alter table so7_friendships enable row level security;
-- 自分が当事者の行だけ読める。書き込みは下のRPC経由に限定する（直接insertは許可しない＝
-- 「対戦したことのある相手にだけ申請できる」という導線を迂回されないようにするため）。
drop policy if exists "so7_friendships_select" on so7_friendships;
create policy "so7_friendships_select" on so7_friendships for select to authenticated
  using (auth.uid() = user_a or auth.uid() = user_b);

-- フレンド申請を出す。既に行があれば何もしない（二重申請・断られた相手への再申請を防ぐ）。
create or replace function so7_request_friend(p_target uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  a uuid;
  b uuid;
  existing text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if p_target is null or p_target = me then return 'invalid'; end if;
  a := least(me, p_target);
  b := greatest(me, p_target);
  select status into existing from so7_friendships where user_a = a and user_b = b;
  if existing is not null then return existing; end if;
  insert into so7_friendships (user_a, user_b, status, requested_by)
    values (a, b, 'pending', me);
  return 'pending';
end;
$$;
revoke execute on function so7_request_friend(uuid) from public;
grant execute on function so7_request_friend(uuid) to authenticated;

-- 申請に返事をする（承認 or 辞退）。申請を出した本人は返事できない。
create or replace function so7_respond_friend(p_other uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  a uuid;
  b uuid;
  row_requested_by uuid;
  row_status text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  a := least(me, p_other);
  b := greatest(me, p_other);
  select requested_by, status into row_requested_by, row_status
    from so7_friendships where user_a = a and user_b = b;
  if row_requested_by is null then return 'none'; end if;
  if row_requested_by = me then return row_status; end if; -- 自分の申請には返事できない
  if row_status <> 'pending' then return row_status; end if;
  update so7_friendships
    set status = case when p_accept then 'accepted' else 'declined' end, updated_at = now()
    where user_a = a and user_b = b;
  return case when p_accept then 'accepted' else 'declined' end;
end;
$$;
revoke execute on function so7_respond_friend(uuid, boolean) from public;
grant execute on function so7_respond_friend(uuid, boolean) to authenticated;

-- フレンドを解除する（成立済み・申請中どちらでも、自分が当事者なら行ごと消す）。
create or replace function so7_remove_friend(p_other uuid)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  n int;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  delete from so7_friendships
    where user_a = least(me, p_other) and user_b = greatest(me, p_other);
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
revoke execute on function so7_remove_friend(uuid) from public;
grant execute on function so7_remove_friend(uuid) to authenticated;

-- 自分のフレンド（成立・申請中・受信した申請）を、相手の表示名・アバター・
-- 最終アクセス日時つきで返す。so7_user_profiles は自分の行しか読めないため、
-- 「自分が当事者の行に出てくる相手の分だけ」をこの関数で解禁する。
-- direction: 'incoming'（相手からの申請）/ 'outgoing'（自分が出した申請）/ 'mutual'（成立）。
-- 🔴【続き1120】この file の末尾で**列を1つ足した版に置き換えている**ので、ここにも drop が要る。
--   無いと、既に新しい版が入っている所で全文を貼り直した時に**ここで落ちる**
--   （create or replace は返す列が違うと断る）。ユーザーは全文貼りを好むので、
--   **この file は上から下まで何度でも通ること**が決まりごと。
drop function if exists so7_get_friends();
create or replace function so7_get_friends()
returns table (
  friend_id uuid,
  status text,
  direction text,
  display_name text,
  avatar text,
  last_seen_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  return query
    select
      case when f.user_a = me then f.user_b else f.user_a end as friend_id,
      f.status,
      case
        when f.status = 'accepted' then 'mutual'
        when f.requested_by = me then 'outgoing'
        else 'incoming'
      end as direction,
      p.display_name,
      p.avatar,
      p.last_seen_at,
      f.created_at
    from so7_friendships f
    left join so7_user_profiles p
      on p.user_id = (case when f.user_a = me then f.user_b else f.user_a end)
    where (f.user_a = me or f.user_b = me)
      -- 断られた申請は自分の画面から静かに消す（相手にも自分にも見せない）。
      and f.status <> 'declined'
    order by f.status, f.created_at desc;
end;
$$;
revoke execute on function so7_get_friends() from public;
grant execute on function so7_get_friends() to authenticated;

-- ============================================================================
-- 修正(2026-09-05): 管理者ダッシュボードの「ログイン履歴」「登録ユーザー一覧」が取れない
--   （ユーザー報告「取得に失敗しました: structure of query does not match function
--     result type」／登録ユーザー一覧が0件）
--
-- 原因: plpgsql の `returns table (...)` は、返す列の型が**厳密に一致**していないと
-- この実行時エラーになる。auth.users.email は text ではなく **character varying(255)**
-- なので、`email text` として返そうとすると落ちる（Supabaseでよくある落とし穴）。
-- count(*) の bigint と integer の 0 を混ぜた coalesce なども同種の事故になりやすい。
-- → **返す列すべてに明示的なキャストを付ける**（これでこの種のエラーは起きなくなる）。
--
-- 実行方法: 下の2つの関数定義をSQL Editorに貼って実行する（既存を置き換えるだけ。
-- 何度実行しても安全）。
-- ============================================================================

drop function if exists so7_get_admin_visit_log(int, int);
create or replace function so7_get_admin_visit_log(p_limit int default 200, p_offset int default 0)
returns table (
  created_at timestamptz,
  user_id uuid,
  email text,
  display_name text,
  total_logins bigint,
  first_login_at timestamptz,
  month_logins bigint
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    with agg as (
      select
        v.user_id as uid,
        count(*) as total,
        min(v.created_at) as first_at,
        count(*) filter (where v.created_at >= date_trunc('month', now())) as this_month
      from so7_visit_log v
      where v.user_id is not null
      group by v.user_id
    )
    select
      v.created_at::timestamptz,
      v.user_id::uuid,
      u.email::text,
      p.display_name::text,
      coalesce(a.total, 0)::bigint,
      a.first_at::timestamptz,
      coalesce(a.this_month, 0)::bigint
    from so7_visit_log v
    left join auth.users u on u.id = v.user_id
    left join so7_user_profiles p on p.user_id = v.user_id
    left join agg a on a.uid = v.user_id
    order by v.created_at desc
    limit p_limit offset p_offset;
end;
$$;
revoke execute on function so7_get_admin_visit_log(int, int) from public;
grant execute on function so7_get_admin_visit_log(int, int) to authenticated;

drop function if exists so7_get_admin_user_list();
create or replace function so7_get_admin_user_list()
returns table (
  user_id uuid,
  email text,
  display_name text,
  created_at timestamptz,
  last_seen_at timestamptz,
  is_guest boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  return query
    select
      u.id::uuid,
      u.email::text,
      p.display_name::text,
      u.created_at::timestamptz,
      p.last_seen_at::timestamptz,
      -- 匿名ログイン（ゲスト）か。auth.users.is_anonymous を第一の根拠にし、無い場合は
      -- 本人が書いた so7_user_profiles.is_guest、それも無ければ「メールアドレスが無い＝
      -- ゲスト」で判定する。
      coalesce(u.is_anonymous, p.is_guest, (u.email is null))::boolean
    from auth.users u
    left join so7_user_profiles p on p.user_id = u.id
    order by u.created_at desc;
end;
$$;
revoke execute on function so7_get_admin_user_list() from public;
grant execute on function so7_get_admin_user_list() to authenticated;

-- ============================================================================
-- 追加(2026-09-05): 「この端末にだけ保存されていた設定」をアカウントにも保存する
--   （ユーザー要望「基本設定が割とリセットされている印象。アカウントに保存すべき情報を
--     再精査してほしい」）
--
-- 対象: CPUの速さ/強さ/人数/自動送り、フェイズの自動スキップ、マスの確認、カード拡大の
--       大きさ・向き、盤面のカードを絵だけにする、手札を画面下に固定、自動処理中のドラッグ
--       制限、ランク戦の通知（ON/OFFと時間帯）。
--
-- 設定ごとに列を足すのではなく **1つの jsonb にまとめる**。列を増やす方式だと、列が1つ
-- 足りないだけでSELECT文全体が失敗し、他の設定まで丸ごと読めなくなる事故が起きる
-- （src/online.js の loadMyPreferences のコメント参照。実際に一度やらかしている）。
-- 読み書きも独立したクエリにしてあるので、この列がまだ無い環境でも他の設定に影響しない。
-- ============================================================================
alter table so7_user_profiles add column if not exists extra_prefs jsonb;

-- ============================================================================
-- 再修正(2026-09-05): 管理者ダッシュボードの「ログイン履歴」「登録ユーザー一覧」が
--   まだ "structure of query does not match function result type" で取れない件
--
-- 前回は `returns table (...)` の各列に明示キャストを付けて直そうとしたが、それでも
-- 直らなかった（ユーザー報告）。plpgsql の returns table は**列の型を1つでも取り違えると
-- 実行時に落ちる**という仕組みそのものが弱いので、**型合わせを一切やめる**ことにした。
-- 結果を jsonb（オブジェクトの配列）1つとして返せば、列の型・列の数・列の順番が
-- 何であっても一致しようがない＝この種のエラーは二度と起きない。
-- クライアント側（src/admin-dashboard.js）は今までどおり「オブジェクトの配列」として
-- 受け取れる（キー名はこれまでと同じ）。
--
-- 【実行方法】ここから下だけを SQL Editor に貼って実行すればよい。
-- 【うまくいかない時の確認用】いま実際にどちらの版が入っているかは、これで見られる:
--   select p.proname, pg_get_function_result(p.oid) as returns
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public'
--     and p.proname in ('so7_get_admin_user_list', 'so7_get_admin_visit_log');
--   → returns が "jsonb" になっていれば、この版が入っている。
-- ============================================================================

drop function if exists so7_get_admin_user_list();
create or replace function so7_get_admin_user_list()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  result jsonb;
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into result
  from (
    select
      u.id as user_id,
      u.email as email,
      p.display_name as display_name,
      u.created_at as created_at,
      p.last_seen_at as last_seen_at,
      -- 匿名ログイン（ゲスト）か。auth.users.is_anonymous を第一の根拠にし、無ければ
      -- 本人が書いた so7_user_profiles.is_guest、それも無ければ「メールアドレスが無い」で判定。
      coalesce(u.is_anonymous, p.is_guest, (u.email is null)) as is_guest
    from auth.users u
    left join so7_user_profiles p on p.user_id = u.id
  ) x;
  return result;
end;
$$;
revoke execute on function so7_get_admin_user_list() from public;
grant execute on function so7_get_admin_user_list() to authenticated;

drop function if exists so7_get_admin_visit_log(int, int);
create or replace function so7_get_admin_visit_log(p_limit int default 200, p_offset int default 0)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  result jsonb;
begin
  if ((auth.jwt() ->> 'email') is distinct from 'asobuzz.asobazunihairarenai@gmail.com' and (auth.jwt() ->> 'email') is distinct from 'shogoshogo0929@gmail.com') then
    raise exception 'not_authorized';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into result
  from (
    with agg as (
      select
        v2.user_id as uid,
        count(*) as total,
        min(v2.created_at) as first_at,
        count(*) filter (where v2.created_at >= date_trunc('month', now())) as this_month
      from so7_visit_log v2
      where v2.user_id is not null
      group by v2.user_id
    )
    select
      v.created_at as created_at,
      v.user_id as user_id,
      u.email as email,
      p.display_name as display_name,
      coalesce(a.total, 0) as total_logins,
      a.first_at as first_login_at,
      coalesce(a.this_month, 0) as month_logins
    from so7_visit_log v
    left join auth.users u on u.id = v.user_id
    left join so7_user_profiles p on p.user_id = v.user_id
    left join agg a on a.uid = v.user_id
    order by v.created_at desc
    limit p_limit offset p_offset
  ) x;
  return result;
end;
$$;
revoke execute on function so7_get_admin_visit_log(int, int) from public;
grant execute on function so7_get_admin_visit_log(int, int) to authenticated;


-- ============================================================================
-- 【2026-09-07・続き477】アドレス移行（https://seven.asobuzz.net/）に伴う、
-- 保存済みアバターURLの読み替え。
--
-- 背景: players.avatar_url は「保存した時に開いていたアドレス」を基準に絶対URLとして
--   保存される（src/online.js の new URL(resolved, window.location.href).href が4箇所）。
--   2026-09-07にアプリのアドレスを移したため、それ以前に保存された行は古いアドレスを
--   指したままになり、戦績管理システムでアバターだけが表示されない。
--   （人がリンクを開く場合は 404.html の案内が拾えるが、画像の読み込みはJSを実行できないので
--     拾えない——これが「アバターのサムネだけ壊れる」症状の正体。）
--
-- 対象: 旧GitHub Pagesのホストを指し、かつ /assets/ を含む行だけ。
--   /assets/ 以降をそのまま新しいアドレスの下に付け替える（リポジトリ名の部分を落とす）。
--   条件に一致しなくなるので、**何度実行しても結果は同じ**（再実行安全）。
--
-- 補足: これ以降に保存される行は、その時点のアドレス＝新しいアドレスになるので対処不要。
--   対局を登録するたびに書き直されるため、遊び続けている人の行は自然に直る。
-- ============================================================================
-- 🔴 注(2026-10-28 続き632): players は**戦績管理システム側のテーブル**で、このファイルは
--   作っていない。本番には相手側が作ったものが在るので通るが、**無い環境ではここで止まり、
--   これ以降の全部（約200行）が反映されない**（続き604 で踏んだのと同じ形の事故）。
--   ローカルのSupabaseで通した時に実際にここで止まったので、**在る時だけ実行する**形にした。
--   本番では今までどおり実行される（挙動は変わらない）。
do $$
begin
  if to_regclass('public.players') is null then
    raise notice 'players が無いので、アバターのアドレスの付け替えは飛ばした（戦績管理システム側のテーブル）';
  else
    update players
       set avatar_url = 'https://seven.asobuzz.net'
                        || substring(avatar_url from position('/assets/' in avatar_url))
     where avatar_url like 'https://asobuzzasobazunihairarenai-dot.github.io/%/assets/%';
  end if;
end $$;

-- ============================================================================
-- 追加(2026-09-18 続き517): 試遊の入口（?trial）から来た人を数える（宣伝の効果測定）
-- ============================================================================
-- source      … どこから来たか。"trial"（?trial）/"trial:cf" など（?trial=cf のように値を付けたリンク）。
--               普通に開いた訪問は null。
-- visitor_key … 端末ごとの無作為な印（アプリが初回に作る）。同じ人の2回目以降を「人数」から除く用。
--               名前・メール・端末の情報とは結び付かない。
-- 何度実行しても安全（if not exists）。この列が無い間も、アプリは従来どおり訪問を記録し続ける。
alter table so7_visit_log add column if not exists source text;
alter table so7_visit_log add column if not exists visitor_key text;
create index if not exists so7_visit_log_source_created_idx on so7_visit_log (source, created_at);

-- 【数え方】SQL Editor でいつでも実行できる（読むだけ・何も変えない）。
-- ① 日ごと・入口ごとの訪問数と人数（日本時間）:
--   select (created_at at time zone 'Asia/Tokyo')::date as 日付, source as 入口,
--          count(*) as 訪問数, count(distinct visitor_key) as 人数
--     from so7_visit_log where source like 'trial%'
--    group by 1, 2 order by 1 desc, 2;
-- ② ここまでの合計:
--   select source as 入口, count(*) as 訪問数, count(distinct visitor_key) as 人数
--     from so7_visit_log where source like 'trial%' group by 1 order by 2 desc;
-- ③ 試遊から来てその後ログインした人数（同じ端末の印で、後の訪問に user_id が付いたもの）:
--   select count(distinct v2.user_id) as ログインした人数
--     from so7_visit_log v1 join so7_visit_log v2 on v2.visitor_key = v1.visitor_key
--    where v1.source like 'trial%' and v2.user_id is not null;

-- ============================================================================
-- 追加(2026-09-19 続き519): 公開してよい「人数だけ」を返す（AsobuzZ コンソールのホームに「今日 N人」を出す用）
-- ============================================================================
-- 訪問の記録（so7_visit_log）そのものは管理者しか読めない（so7_get_admin_stats の方針のまま）。
-- ここは**数字だけ**を返す——名前・メール・ID・時刻は一切出さない。公開鍵（anon）で呼べる。
-- 「今日」は日本時間の0時で切る（current_date は UTC なので、日本の朝9時で日付が変わってしまう）。
-- 管理者本人とローカルでの確認の訪問は、記録する側（online.js の recordVisit）で既に除いてある。
-- 何度実行しても安全（create or replace／grant は重ねても同じ）。
create or replace function so7_public_counts()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'loginsToday', (
      select count(distinct user_id) from so7_visit_log
       where user_id is not null
         and created_at >= ((now() at time zone 'Asia/Tokyo')::date::timestamp at time zone 'Asia/Tokyo')
    ),
    'visitsToday', (
      select count(*) from so7_visit_log
       where created_at >= ((now() at time zone 'Asia/Tokyo')::date::timestamp at time zone 'Asia/Tokyo')
    ),
    -- 【2026-10-11・続き578】試遊の入口（?trial）から来た今日の人数と訪問数。
    -- 上の loginsToday は user_id is not null で数えるので、**登録せずに遊べる試遊の人は
    -- 全員落ちる**（「今日 0人」のままに見える原因）。source は続き517 で入れた列で、
    -- ?trial なら 'trial'、?trial=cf なら 'trial:cf' が入る。visitor_key は端末ごとの無作為な
    -- 印（名前・メール・端末の情報とは結び付かない）。**返すのは数だけで、タグの内訳は返さない**
    -- ——この関数は公開鍵で誰でも呼べるので、出す情報は必要最小限にする。
    -- 「今日」の切り方は上の2つとまったく同じ日本時間0時。
    'trialToday', (
      select count(distinct visitor_key) from so7_visit_log
       where source like 'trial%'
         and created_at >= ((now() at time zone 'Asia/Tokyo')::date::timestamp at time zone 'Asia/Tokyo')
    ),
    'trialVisitsToday', (
      select count(*) from so7_visit_log
       where source like 'trial%'
         and created_at >= ((now() at time zone 'Asia/Tokyo')::date::timestamp at time zone 'Asia/Tokyo')
    ),
    'totalUsers', (select count(*) from so7_user_profiles)
  );
$$;
revoke execute on function so7_public_counts() from public;
grant execute on function so7_public_counts() to anon, authenticated;

-- ============================================================================
-- 追加(2026-10-20・続き602): 不具合報告をくれた人へ、アプリの中でお礼と結果を伝える
--   ユーザー要望「debug報告者に、内容が解決した際にそのことをアプリ内でお礼とともに
--   通知してあげたい」。
--
-- 【設計の勘所】
--  ① so7_bug_reports には SELECT ポリシーが一切無い（＝生ログは管理者しか読めない）ので、
--     報告した本人が「自分の報告」を読む口が存在しなかった。そこで本人の行だけを返す
--     SECURITY DEFINER 関数を足す。返すのは **id・日時・本人が書いた文・直った内容** だけで、
--     アクションログ/コンソールログ/画面の状態は返さない（本人のものでも、出す必要が無い）。
--  ② 🔴 **「対処済み」になっただけでは通知しない。管理者が「直った内容(fixed_note)」を
--     書いた時だけ通知する。** 管理画面には「すべて対処済みにする」という一括ボタンがあり
--     （so7_resolve_all_bug_reports、溜まった一覧を畳むためのもの）、対処済み＝通知の条件に
--     すると、**そのボタン1回で全員に「直りました」という嘘が一斉に飛ぶ**。一言を書く手間を
--     トリガーにすることで、事故を仕組みで防ぎ、同時に中身のある通知になる。
--  ③ 一度見せたら二度と出さないため thanked_at を立てる（端末のlocalStorageではなくDBに
--     持つ＝別の端末で見ても二重に出ない）。
--  ⚠ ログインせずに送られた報告（user_id が null。試遊・ゲストの経路）には届かない。
--     誰の報告か分からないため。これは仕組み上の限界。
-- ============================================================================

alter table so7_bug_reports add column if not exists fixed_note text;      -- 直った内容（管理者が書く）
alter table so7_bug_reports add column if not exists thanked_at timestamptz; -- 本人がお礼を見た時刻

-- ① 本人が「自分あての、まだ見ていないお知らせ」を取る。
-- 【続き603・2026-10-20で作り替え】**「直した内容」はコード側（handled-bug-reports.js の
-- BUG_REPORT_FIX_NOTES）にも置けるようにした**ので、ここで `fixed_note is not null` で絞って
-- しまうと**コードに書いた文が永久に届かない**（Claude は管理者としてログインできないので
-- DB には書けない）。絞りは「本人のもの」「まだ見ていない」だけにして、**何を見せるか
-- （見せないか）はクライアント側が決める**:
--   ・DBに文があればそれを使う（管理画面の「📨 お礼を書く」。言い回しの上書き用）
--   ・無ければコード側の文を使う
--   ・どちらにも無ければ**何も出さない**（＝「すべて対処済みにする」ボタンを押しても
--     嘘の通知は飛ばない。この保証は維持されている）
-- 件数の上限は50（報告がたくさんある人でも1回の問い合わせで済む）。
-- ⚠ 戻り値の列を増やしたので `create or replace` では変更できない＝先に drop する。
drop function if exists so7_get_my_fixed_bug_reports();
create or replace function so7_get_my_fixed_bug_reports()
returns table (
  id bigint,
  created_at timestamptz,
  comment text,
  fixed_note text,
  resolved boolean
)
language sql
security definer
set search_path = public
as $$
  select b.id, b.created_at, b.comment, b.fixed_note, b.resolved
  from so7_bug_reports b
  where b.user_id = auth.uid()
    and b.thanked_at is null
  order by b.created_at asc
  limit 50
$$;
revoke execute on function so7_get_my_fixed_bug_reports() from public;
grant execute on function so7_get_my_fixed_bug_reports() to authenticated;

-- ② 見たことを記録する（本人の行だけ）。実際に更新した件数を返す
--    （0なら「自分の行ではない」＝静かに失敗していないか呼び出し側で分かる。
--     姉妹リポジトリでRLS欠落を「エラー無し・0件」で踏んだ教訓と同じ考え方）。
-- 🔴【続き939】全文を流し直せるように、ここでも先に落とす（下の方で戻り値を jsonb へ
--   変えた定義が在るので、落とさないと「戻り値は変えられない」で止まる）。
drop function if exists so7_ack_bug_report(bigint[]);
create or replace function so7_ack_bug_report(p_ids bigint[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update so7_bug_reports
     set thanked_at = now()
   where id = any(coalesce(p_ids, '{}'::bigint[]))
     and user_id = auth.uid()
     and thanked_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function so7_ack_bug_report(bigint[]) from public;
grant execute on function so7_ack_bug_report(bigint[]) to authenticated;

-- ③ 管理者が「直った内容」を書く。空文字を渡したら消す（通知を取り消せるように）。
--    あわせて対処済みにもする（書いたのに未対処のまま、という食い違いを作らない）。
create or replace function so7_set_bug_report_note(p_id bigint, p_note text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
  v_note text;
begin
  if (auth.jwt() ->> 'email') not in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com') then
    return 0;
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  update so7_bug_reports
     set fixed_note = v_note,
         resolved = case when v_note is null then resolved else true end
   where id = p_id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function so7_set_bug_report_note(bigint, text) from public;
grant execute on function so7_set_bug_report_note(bigint, text) to authenticated;

-- ④ 管理者の一覧にも「直った内容」と「本人が見たか」を出す（列を増やすので drop → 作り直し）。
--    列は**末尾に足す**（既存の呼び出し側は列名で読むので、増えても壊れない）。
drop function if exists so7_get_admin_bug_reports();
create or replace function so7_get_admin_bug_reports()
returns table (
  id bigint,
  created_at timestamptz,
  email text,
  display_name text,
  comment text,
  action_log text,
  console_log text,
  context jsonb,
  resolved boolean,
  fixed_note text,
  thanked_at timestamptz,
  has_account boolean
)
language sql
security definer
set search_path = public
as $$
  select b.id, b.created_at, u.email, p.display_name,
         b.comment, b.action_log, b.console_log, b.context, b.resolved,
         b.fixed_note, b.thanked_at, (b.user_id is not null) as has_account
  from so7_bug_reports b
  left join auth.users u on u.id = b.user_id
  left join so7_user_profiles p on p.user_id = b.user_id
  where (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
  order by b.created_at desc
$$;
revoke execute on function so7_get_admin_bug_reports() from public;
grant execute on function so7_get_admin_bug_reports() to authenticated;

-- ============================================================================
-- 追加（2026-11-03・続き659）: フェイズの記録（turn_phase）を共有ステートに残す
-- ============================================================================
-- #167 で「オンラインで対局中に再読み込みすると必ずロックフェイズから再開し、そのターン
-- 2枚目のロックができてしまう」を直したつもりだったが、**保存する場所が無かった**。
--   ・src/state.js は turnPhase を持ち、SET_TURN_PHASE で更新する      … できていた
--   ・Edge Function の reduce も turnPhase を作る                      … できていた
--   ・🔴 **DBへ書く列が無い**                                          … 無かった
--   ・🔴 **読み戻して hydrateState へ渡していない**                    … 無かった
-- そのため fetchAndHydrate のたびに state.turnPhase が undefined へ上書きされ、
-- phase-automation.js の restorableTurnPhase() が常に null を返していた
-- （＝#167 は一度も効いていなかった。2026-11-03 に tools/check-hydrate-fields.mjs で発覚）。
--
-- 中身の形は src/state.js と同じ:
--   { player, phase: "hand"|"move", turnNumber, moveActionTaken } | null
-- ロックフェイズは「再開時の既定」なので記録しない（書き込みは1ターンに最大2〜3回）。
alter table so7_games add column if not exists turn_phase jsonb;

-- so7_apply_and_commitの再定義（turn_phaseをupdate対象の列に追加しただけで、
-- それ以外は直前の定義とまったく同じ）。
create or replace function so7_apply_and_commit(
  p_game_id text,
  p_expected_version int,
  p_games_patch jsonb,
  p_tokens jsonb,
  p_piles jsonb
) returns void
language plpgsql
security definer
as $$
declare
  v_current_version int;
begin
  select version into v_current_version from so7_games where id = p_game_id for update;
  if v_current_version is null then
    raise exception 'game_not_found';
  end if;
  if v_current_version <> p_expected_version then
    raise exception 'version_conflict';
  end if;

  delete from so7_game_tokens where game_id = p_game_id;
  insert into so7_game_tokens (
    game_id, token_id, kind, card_id, face_up, color, piece_player,
    zone, row, col, side, idx, hand_player, reveal_source, arrival_suppressed, my_deck_owner, order_index
  )
  select
    p_game_id,
    t->>'token_id',
    t->>'kind',
    t->>'card_id',
    coalesce((t->>'face_up')::boolean, false),
    t->>'color',
    t->>'piece_player',
    t->>'zone',
    (t->>'row')::int,
    (t->>'col')::int,
    t->>'side',
    (t->>'idx')::int,
    t->>'hand_player',
    t->>'reveal_source',
    coalesce((t->>'arrival_suppressed')::boolean, false),
    t->>'my_deck_owner',
    coalesce((t->>'order_index')::int, 0)
  from jsonb_array_elements(p_tokens) as t;

  delete from so7_game_piles where game_id = p_game_id;
  insert into so7_game_piles (game_id, pile_name, cards)
  select p_game_id, p->>'pile_name', p->'cards'
  from jsonb_array_elements(p_piles) as p;

  update so7_games set
    active_players = coalesce(p_games_patch->'active_players', active_players),
    turn_player = coalesce(p_games_patch->>'turn_player', turn_player),
    turn_number = coalesce((p_games_patch->>'turn_number')::int, turn_number),
    round_number = coalesce((p_games_patch->>'round_number')::int, round_number),
    start_player = coalesce(p_games_patch->>'start_player', start_player),
    status = coalesce(p_games_patch->>'status', status),
    timer_config = coalesce(p_games_patch->'timer_config', timer_config),
    pending_final_lock = coalesce(p_games_patch->'pending_final_lock', pending_final_lock),
    pending_contact = coalesce(p_games_patch->'pending_contact', pending_contact),
    pending_timer_toggle = coalesce(p_games_patch->'pending_timer_toggle', pending_timer_toggle),
    timer_toggle_reject_streak = coalesce(p_games_patch->'timer_toggle_reject_streak', timer_toggle_reject_streak),
    pending_auto_processing_toggle = coalesce(p_games_patch->'pending_auto_processing_toggle', pending_auto_processing_toggle),
    -- 【#167・続き659】フェイズの記録。null を入れて消せるよう、他の pending_* と同じ形にする
    -- （patch に 'turn_phase' が無い時だけ今の値を残す＝coalesce の既定の働き）。
    turn_phase = coalesce(p_games_patch->'turn_phase', turn_phase),
    -- マイデッキ戦フラグ（BOOTSTRAP_GAME時にだけ patch に含まれる。boolean列なので ->> して ::boolean）。
    my_deck_mode = coalesce((p_games_patch->>'my_deck_mode')::boolean, my_deck_mode),
    version = version + 1
  where id = p_game_id;
end;
$$;

-- ══════════════════════════════════════════════════════════════════════════
-- カードの持ち物・パック・ワイルドカード・デイリー／ウィークリー（2026-11-15・続き728）
-- ══════════════════════════════════════════════════════════════════════════
-- ユーザー要望: 「MTGAみたいにデイリー報酬とかウィークリー報酬とかも入れたい」
--   「カケラで買うのも賛成」「同じ種類で7枚以上になったダブりはワイルドカードの欠片的なのに
--   なって数枚溜まるとワイルドカードになって任意のカードと交換できるように。オンリーワイルドと
--   ノーマルワイルドを用意するのはどうかな？」「もちろんアカウントに持たせます」
--
-- ■ 決まり（ユーザー判断・2026-11-15）
--   ・マイ山札に N 枚入れるには、その札を **N 枚持っている**必要がある（MTGA 方式）。
--   ・1種類の上限は **7枚**（公式の山札カスタマイズルール②）。ONLYカードは **1枚**（※）。
--   ・上限を超えて出たダブりは**欠片**になる。**欠片7個でワイルドカード1枚**。
--     ノーマル用（wild_*）と ONLY 用（only_*）を別々に数える。
--   ・ワイルドカード1枚で、その種別の**どの札でも1枚**もらえる。
--
-- 🔴 **リメイクの33種は最初から全員が7枚ずつ持っている扱い**にして、この表には入れない。
--   ⇒ ①既に遊んでいる人の出来ることが1つも減らない ②行が一気に増えない
--     ③「配り直し」のための移行作業が要らない。
--
-- 🔴 残高(so7_user_currency)と同じ扱いにする: RLS は有効だが authenticated への
--   INSERT/UPDATE ポリシーは**一切付けない**（SELECT だけ）。増減は必ず下の
--   SECURITY DEFINER 関数を通す——直接 update を許すと、クライアントから持ち物を
--   好きなだけ増やせてしまう。
-- 🔴 **パックの中身を決めるのもサーバー**（so7_open_pack）。クライアントで引くと
--   「欲しい札が出るまでやり直す」ができてしまう。
--
-- ⚠ 日付は current_date（UTC）。既にある so7_claim_daily_login_bonus と**同じ基準**に
--   そろえてある（日本時間だと朝9時に変わる）。ズラすならあちらと一緒に直すこと。

create table if not exists so7_user_cards (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id text not null,
  copies int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, card_id)
);
alter table so7_user_cards enable row level security;
drop policy if exists "so7_user_cards_select" on so7_user_cards;
create policy "so7_user_cards_select" on so7_user_cards for select to authenticated
  using (user_id = auth.uid());

-- パック・ワイルドカード・デイリー／ウィークリーの進み具合は、残高と同じ1行に持たせる
-- （so7_user_currency は user_id が主キーの「1人1行」。表を増やさない）。
alter table so7_user_currency add column if not exists packs int not null default 0;
alter table so7_user_currency add column if not exists wild_shards int not null default 0;
alter table so7_user_currency add column if not exists wild_cards int not null default 0;
alter table so7_user_currency add column if not exists only_shards int not null default 0;
alter table so7_user_currency add column if not exists only_cards int not null default 0;
alter table so7_user_currency add column if not exists daily_challenge_date date;
alter table so7_user_currency add column if not exists daily_challenge_progress int not null default 0;
alter table so7_user_currency add column if not exists daily_challenge_claimed boolean not null default false;
alter table so7_user_currency add column if not exists weekly_start date;
alter table so7_user_currency add column if not exists weekly_wins int not null default 0;
alter table so7_user_currency add column if not exists weekly_claimed int not null default 0;

-- ── パックに入り得る札（**0th拡張の33種だけ**）──────────────────────────
-- 🔴【#935・続き974】ユーザー指摘「1st EDITION はパックではなく**箱**です。なので
--   パックから出てくるのは間違っています」⇒ 1st の19種をここから外した。
--   ⓘ ワイルドカードの交換（so7_redeem_wildcard）も**この表**を見ているので、
--     外したことで「ワイルドカードで 1st を取る」道も同時に塞がる。
-- 🔴 src/cards-data-ex0.js / src/cards-data-1st.js の**写し**。手で書かず
--   scratchpad の生成スクリプトが吐いたもの。**tools/check-card-packs.mjs が毎回照合する**
--   （ズレたら赤くなる。続き671 の「まぜる」の写しと同じ守り方）。
-- ⓘ is_only は「絵の左下に ONLY と印字されている札」＝1枚しか入れられない（公式ルール※）。
drop function if exists so7_pack_pool();
create or replace function so7_pack_pool()
returns table (card_id text, is_only boolean)
language sql
immutable
as $$
  select * from (values
    ('ex0-orange-bus'::text, false::boolean),
    ('ex0-yellow-reach-cancel', false),
    ('ex0-green-lost-forest', false),
    ('ex0-blue-appraiser', false),
    ('ex0-pink-wish-for-peace', false),
    ('ex0-purple-hidden-fortune', false),
    ('ex0-red-beginning', false),
    ('ex0-orange-bus-stop', false),
    ('ex0-yellow-gate-charge', false),
    ('ex0-green-creation', false),
    ('ex0-blue-strict-watch', false),
    ('ex0-pink-mystic-fruit', false),
    ('ex0-purple-redo-key', false),
    ('ex0-flute-red', false),
    ('ex0-flute-orange', false),
    ('ex0-flute-yellow', false),
    ('ex0-flute-green', false),
    ('ex0-flute-blue', false),
    ('ex0-flute-pink', false),
    ('ex0-flute-purple', false),
    ('ex0-red-joyner', true),
    ('ex0-orange-mccool', true),
    ('ex0-yellow-little-mouse', true),
    ('ex0-green-peterhood', true),
    ('ex0-blue-jake', true),
    ('ex0-pink-yaeza', true),
    ('ex0-purple-vivian', true),
    ('ex0-white-pure-burger', false),
    ('ex0-white-someones-shadow', true),
    ('ex0-white-dragon', true),
    ('ex0-black-bad-burger', false),
    ('ex0-black-vood-contract', true),
    ('ex0-red-crimson-fist', false)
  ) as t(card_id, is_only);
$$;
grant execute on function so7_pack_pool() to authenticated;

-- ── 日付・週の繰り越し ───────────────────────────────────────────────────
-- デイリー／ウィークリーに触る関数は、**最初に必ずこれを呼ぶ**（行が無ければ作る）。
-- 1か所にまとめてあるので、2つの関数で別々の繰り越しを書いてズレることがない。
drop function if exists so7_roll_periods();
create or replace function so7_roll_periods()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  insert into so7_user_currency (user_id, balance) values (v_uid, 0)
    on conflict (user_id) do nothing;
  update so7_user_currency
    set daily_challenge_date = current_date,
        daily_challenge_progress = 0,
        daily_challenge_claimed = false,
        updated_at = now()
    where user_id = v_uid
      and (daily_challenge_date is null or daily_challenge_date <> current_date);
  update so7_user_currency
    set weekly_start = date_trunc('week', current_date)::date,
        weekly_wins = 0,
        weekly_claimed = 0,
        updated_at = now()
    where user_id = v_uid
      and (weekly_start is null or weekly_start <> date_trunc('week', current_date)::date);
end;
$$;
revoke execute on function so7_roll_periods() from public;
grant execute on function so7_roll_periods() to authenticated;

-- ── その日のデイリーチャレンジ ───────────────────────────────────────────
-- 🔴 **日付から決める**（全員同じ・サーバーが覚えておく必要がない）。
--   kind はクライアントが文にする合図で、goal は達成に必要な数。
--   'win'  … 1回勝つ（CPU戦でもよい）
--   'play' … 2回遊ぶ
--   'lock' … カードを5枚ロックする
drop function if exists so7_daily_challenge_of(date);
create or replace function so7_daily_challenge_of(p_day date)
returns table (kind text, goal int)
language sql
immutable
as $$
  -- 🔴 **番号で選ぶ**。VALUES の並び順は規格上保証されないので、offset で選ぶと
  --   ある日突然ちがうチャレンジが出かねない。
  select t.kind, t.goal from (values
    (0, 'win'::text, 1),
    (1, 'play'::text, 2),
    (2, 'lock'::text, 5)
  ) as t(n, kind, goal)
  where t.n = (extract(doy from p_day)::int % 3);
$$;
grant execute on function so7_daily_challenge_of(date) to authenticated;

-- ── いまの持ち物をまとめて返す ───────────────────────────────────────────
-- 画面が1回の呼び出しで全部そろうようにする（カードの表・パック・ワイルド・デイリー・週）。
-- ⓘ cards は { "<cardId>": 枚数 } の形。**リメイクの33種は入っていない**（全員7枚持ち扱い）。
-- ⓘ daily.kind は日付から決まる（全員同じ）。goal と合わせてクライアントが文にする。
drop function if exists so7_get_my_collection();
create or replace function so7_get_my_collection()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_cur record;
  v_cards jsonb;
  v_kind text;
  v_goal int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select * into v_cur from so7_user_currency where user_id = v_uid;
  select coalesce(jsonb_object_agg(card_id, copies), '{}'::jsonb) into v_cards
    from so7_user_cards where user_id = v_uid and copies > 0;
  select kind, goal into v_kind, v_goal from so7_daily_challenge_of(current_date);
  return jsonb_build_object(
    'balance', coalesce(v_cur.balance, 0),
    'packs', coalesce(v_cur.packs, 0),
    'wildShards', coalesce(v_cur.wild_shards, 0),
    'wildCards', coalesce(v_cur.wild_cards, 0),
    'onlyShards', coalesce(v_cur.only_shards, 0),
    'onlyCards', coalesce(v_cur.only_cards, 0),
    'cards', v_cards,
    'daily', jsonb_build_object(
      'kind', v_kind, 'goal', v_goal,
      'progress', coalesce(v_cur.daily_challenge_progress, 0),
      'claimed', coalesce(v_cur.daily_challenge_claimed, false),
      'reward', 30
    ),
    'weekly', jsonb_build_object(
      'wins', coalesce(v_cur.weekly_wins, 0),
      'claimed', coalesce(v_cur.weekly_claimed, 0),
      'steps', jsonb_build_array(3, 7, 12)
    )
  );
end;
$$;
revoke execute on function so7_get_my_collection() from public;
grant execute on function so7_get_my_collection() to authenticated;

-- ── デイリー／ウィークリーの進み ─────────────────────────────────────────
-- クライアントが対局の区切りで呼ぶ。p_kind が今日のチャレンジと一致する時だけ進む。
-- ⚠ 'win' は**週の勝利数にも**足す（週の報酬はパック）。
drop function if exists so7_note_progress(text, int);
create or replace function so7_note_progress(p_kind text, p_amount int default 1)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
  v_goal int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    return so7_get_my_collection();
  end if;
  perform so7_roll_periods();
  select kind, goal into v_kind, v_goal from so7_daily_challenge_of(current_date);
  if p_kind = v_kind then
    update so7_user_currency
      set daily_challenge_progress = least(daily_challenge_progress + p_amount, v_goal),
          updated_at = now()
      where user_id = v_uid;
  end if;
  if p_kind = 'win' then
    update so7_user_currency
      set weekly_wins = weekly_wins + p_amount, updated_at = now()
      where user_id = v_uid;
  end if;
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_note_progress(text, int) from public;
grant execute on function so7_note_progress(text, int) to authenticated;

-- ── デイリーチャレンジの受け取り ─────────────────────────────────────────
drop function if exists so7_claim_daily_challenge();
create or replace function so7_claim_daily_challenge()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_goal int;
  v_progress int;
  v_claimed boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select goal into v_goal from so7_daily_challenge_of(current_date);
  select daily_challenge_progress, daily_challenge_claimed
    into v_progress, v_claimed
    from so7_user_currency where user_id = v_uid for update;
  if v_claimed then
    raise exception 'already_claimed';
  end if;
  if coalesce(v_progress, 0) < v_goal then
    raise exception 'not_complete';
  end if;
  update so7_user_currency
    set balance = balance + 30, daily_challenge_claimed = true, updated_at = now()
    where user_id = v_uid;
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_claim_daily_challenge() from public;
grant execute on function so7_claim_daily_challenge() to authenticated;

-- ── ウィークリーの受け取り（勝利数の節目ごとにパック）────────────────────
-- 節目は 3勝 / 7勝 / 12勝 の3段。届いている段を**まとめて**受け取る。
-- weekly_claimed は「受け取り済みの段の数」。
drop function if exists so7_claim_weekly();
create or replace function so7_claim_weekly()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_wins int;
  v_claimed int;
  v_steps int[] := array[3, 7, 12];
  v_reached int := 0;
  i int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select weekly_wins, weekly_claimed into v_wins, v_claimed
    from so7_user_currency where user_id = v_uid for update;
  for i in 1..array_length(v_steps, 1) loop
    if coalesce(v_wins, 0) >= v_steps[i] then
      v_reached := i;
    end if;
  end loop;
  if v_reached <= coalesce(v_claimed, 0) then
    raise exception 'nothing_to_claim';
  end if;
  update so7_user_currency
    set packs = packs + (v_reached - coalesce(v_claimed, 0)),
        weekly_claimed = v_reached,
        updated_at = now()
    where user_id = v_uid;
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_claim_weekly() from public;
grant execute on function so7_claim_weekly() to authenticated;

-- ── パックを買う ─────────────────────────────────────────────────────────
-- 🔴 値段は**サーバーが決める**（1パック 100 かけら）。クライアントから cost を
--   受け取ると 0 を渡せてしまう。⚠ 画面に出す値段は src/card-packs.js の PACK_COST。
--   **tools/check-card-packs.mjs が両方そろっているか見る。**
drop function if exists so7_buy_pack(int);
create or replace function so7_buy_pack(p_count int default 1)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  c_cost constant int := 100;
  v_n int := greatest(1, least(coalesce(p_count, 1), 10));
  v_balance int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select balance into v_balance from so7_user_currency where user_id = v_uid for update;
  if coalesce(v_balance, 0) < c_cost * v_n then
    raise exception 'insufficient_balance';
  end if;
  update so7_user_currency
    set balance = balance - c_cost * v_n, packs = packs + v_n, updated_at = now()
    where user_id = v_uid;
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_buy_pack(int) from public, anon;
grant execute on function so7_buy_pack(int) to authenticated;

-- ── パックを開ける ───────────────────────────────────────────────────────
-- 🔴 **引くのはここ（サーバー）**。1パック 7枚。
--   ・まだ上限に達していない札を優先して引く（同じ札ばかり出ないように）
--   ・最後の1枚は**レア枠**＝ONLYカードから引く
--   ・同じパックに同じ札は入らない
--   ・上限（ノーマル 7枚 / ONLY 1枚）に達している札が出たら**欠片**になる
--   ・欠片が 7 個たまるたびにワイルドカード1枚へ自動で両替する
drop function if exists so7_open_pack();
create or replace function so7_open_pack()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_packs int;
  v_rare text;
  v_row record;
  v_drawn jsonb := '[]'::jsonb;
  v_new boolean;
  v_shard boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select packs into v_packs from so7_user_currency where user_id = v_uid for update;
  if coalesce(v_packs, 0) < 1 then
    raise exception 'no_pack';
  end if;
  update so7_user_currency set packs = packs - 1, updated_at = now() where user_id = v_uid;

  -- レア枠（ONLYカードから1枚。まだ持っていないものを優先）。
  select m.card_id into v_rare from (
    select p.card_id, p.is_only,
           coalesce(c.copies, 0) as copies,
           case when p.is_only then 1 else 7 end as cap
      from so7_pack_pool() p
      left join so7_user_cards c on c.user_id = v_uid and c.card_id = p.card_id
  ) m
  where m.is_only
  order by (m.copies >= m.cap), random()
  limit 1;

  -- 通常枠＋レア枠をまとめて applying する（レア枠は最後に並べる＝めくる順）。
  for v_row in
    with mine as (
      select p.card_id, p.is_only,
             coalesce(c.copies, 0) as copies,
             case when p.is_only then 1 else 7 end as cap
        from so7_pack_pool() p
        left join so7_user_cards c on c.user_id = v_uid and c.card_id = p.card_id
    ),
    commons as (
      select * from mine
      where card_id is distinct from v_rare
      order by (copies >= cap), random()
      limit 6
    )
    select card_id, is_only, copies, cap, false as rare from commons
    union all
    select card_id, is_only, copies, cap, true as rare from mine where card_id = v_rare
  loop
    if v_row.copies < v_row.cap then
      insert into so7_user_cards (user_id, card_id, copies) values (v_uid, v_row.card_id, 1)
        on conflict (user_id, card_id) do update
          set copies = so7_user_cards.copies + 1, updated_at = now();
      v_new := (v_row.copies = 0);
      v_shard := false;
    else
      if v_row.is_only then
        update so7_user_currency set only_shards = only_shards + 1, updated_at = now() where user_id = v_uid;
      else
        update so7_user_currency set wild_shards = wild_shards + 1, updated_at = now() where user_id = v_uid;
      end if;
      v_new := false;
      v_shard := true;
    end if;
    v_drawn := v_drawn || jsonb_build_object(
      'cardId', v_row.card_id, 'only', v_row.is_only,
      'isNew', v_new, 'shard', v_shard, 'rare', v_row.rare
    );
  end loop;

  -- 欠片がたまったらワイルドカードへ両替（1回の計算でまとめて）。
  update so7_user_currency set
    wild_cards = wild_cards + wild_shards / 7,
    wild_shards = wild_shards % 7,
    only_cards = only_cards + only_shards / 7,
    only_shards = only_shards % 7,
    updated_at = now()
    where user_id = v_uid;

  return jsonb_build_object('drawn', v_drawn, 'collection', so7_get_my_collection());
end;
$$;
revoke execute on function so7_open_pack() from public;
grant execute on function so7_open_pack() to authenticated;

-- ── ワイルドカードを使う ─────────────────────────────────────────────────
-- ワイルドカード1枚で、その種別（ノーマル／ONLY）のどの札でも1枚もらえる。
-- ⚠ もう上限まで持っている札には使えない（無駄打ちさせない）。
drop function if exists so7_redeem_wildcard(text);
create or replace function so7_redeem_wildcard(p_card_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_only boolean;
  v_cap int;
  v_copies int;
  v_have int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select is_only into v_only from so7_pack_pool() where card_id = p_card_id;
  if v_only is null then
    raise exception 'unknown_card';
  end if;
  v_cap := case when v_only then 1 else 7 end;
  select copies into v_copies from so7_user_cards where user_id = v_uid and card_id = p_card_id for update;
  if coalesce(v_copies, 0) >= v_cap then
    raise exception 'already_max';
  end if;
  if v_only then
    select only_cards into v_have from so7_user_currency where user_id = v_uid for update;
  else
    select wild_cards into v_have from so7_user_currency where user_id = v_uid for update;
  end if;
  if coalesce(v_have, 0) < 1 then
    raise exception 'no_wildcard';
  end if;
  if v_only then
    update so7_user_currency set only_cards = only_cards - 1, updated_at = now() where user_id = v_uid;
  else
    update so7_user_currency set wild_cards = wild_cards - 1, updated_at = now() where user_id = v_uid;
  end if;
  insert into so7_user_cards (user_id, card_id, copies) values (v_uid, p_card_id, 1)
    on conflict (user_id, card_id) do update
      set copies = so7_user_cards.copies + 1, updated_at = now();
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_redeem_wildcard(text) from public;
grant execute on function so7_redeem_wildcard(text) to authenticated;

-- ── 管理用（テストのため全部そろえる／持ち物を空にする）──────────────────
-- ⚠ 管理者だけが押せる画面から呼ぶ。SQL 側では**誰でも呼べる**ので、
--   本番で配る前に管理者判定を足すか、この2つを落とすこと。
drop function if exists so7_admin_grant_all_cards();
create or replace function so7_admin_grant_all_cards()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  insert into so7_user_cards (user_id, card_id, copies)
    select v_uid, card_id, case when is_only then 1 else 7 end from so7_pack_pool()
    on conflict (user_id, card_id) do update
      set copies = excluded.copies, updated_at = now();
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_admin_grant_all_cards() from public;
grant execute on function so7_admin_grant_all_cards() to authenticated;

drop function if exists so7_admin_reset_cards();
create or replace function so7_admin_reset_cards()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  delete from so7_user_cards where user_id = v_uid;
  update so7_user_currency
    set wild_shards = 0, wild_cards = 0, only_shards = 0, only_cards = 0, updated_at = now()
    where user_id = v_uid;
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_admin_reset_cards() from public;
grant execute on function so7_admin_reset_cards() to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- 【2026-11-15・続き735・#677】ランク戦の「待機人数だけ」を読む関数。
--
-- 🔴 なぜ要るか（報告「ランク戦待機中にアプリを閉じて戻ると『1人が待機中』が自分になる」）:
--   so7_ranked_poll() は**先頭で必ずハートビートを打つ**
--     update so7_ranked_queue set last_seen = now() where user_id = auth.uid();
--   ところがこの関数を、**待機画面ではない所からも呼んでいた**:
--     ・ホーム画面の「n人が待機中」の札（15秒ごと）
--     ・ランク戦のお知らせ（ranked-notify.js・バックグラウンド）
--   ⇒ 待機中にアプリを閉じて戻ると、**自分の古いキュー行が自分のポーリングで生き返り**、
--     25秒で消えるはずの離脱処理をすり抜けて**いつまでもキューに残る**。
--     しかも待機画面は出ていないので、組まれても『対戦開始』を押せない（AFK扱いになる）。
--     画面には、その自分1人が『1人が待機中』として出ていた。
--
-- ⇒ **数えるだけの関数**を分ける。ハートビートを打たず、**自分を数に入れない**。
--   my_status は『自分がまだキューに残っているか』。待機画面を出していないのに waiting なら、
--   クライアントが自分でキューから抜ける（押せない約束を残さない）。
drop function if exists so7_ranked_waiting_count();
create or replace function so7_ranked_waiting_count()
returns table(waiting_count int, my_status text)
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  -- 🔴 ここでハートビートを打たない（それが #677 の原因そのもの）。掃除もしない
  --    （読むだけの関数が行を消すと、呼ぶ側の数が呼ぶたびに変わる）。
  waiting_count := (select count(*) from so7_ranked_queue
                    where status = 'waiting'
                      and last_seen > now() - interval '25 seconds'
                      and user_id <> v_uid);
  select status into my_status from so7_ranked_queue where user_id = v_uid;
  return next;
end;
$$;
revoke execute on function so7_ranked_waiting_count() from public;
grant execute on function so7_ranked_waiting_count() to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- 【2026-11-15・続き738・#683】デイリーチャレンジを **1日3つ** に／種類を増やす／
-- 報酬を**セヴル**に（ユーザー要望「タイトルくらいは入れる？１個じゃなくて同時に３つ
-- くらいあってもいいよね。あと報酬はパックだけじゃなくてセヴルでもいいよね。」）。
--
-- ⚠ 既存の列（daily_challenge_date / _progress / _claimed）は**消さない**
--    ——本番で動いているものを壊さないため。新しい配列の列を足して、そちらを使う。
--    古い列は日付の判定にだけ使い続ける（_date）。
alter table so7_user_currency add column if not exists daily_progress int[] not null default array[0,0,0];
alter table so7_user_currency add column if not exists daily_claimed boolean[] not null default array[false,false,false];

-- 🔴 1日3つ。**番号で選ぶ**（VALUES の並び順は規格上保証されないので offset では選ばない）。
--   その日の3つは `(doy*5 + 0,1,2) % 件数` ＝**必ず違う3つ**（連番なので重複しない）。
--   5 は件数(12)と互いに素なので、12日かけて全部の組み合わせが回る。
--   ⓘ kind の文（題と説明）は**クライアントが持つ**（英語に切り替えられるようにするため）。
drop function if exists so7_daily_challenge_of(date);
-- 🔴【続き854】**1ゲージ進むごとに少しだけセヴルが入る**（ユーザー判断
--   「デイリーで1ゲージ増えるだけで少しだけセヴル貰えるようにしない？」）。
--   目標を7にして重くなったぶん、**最後まで行かなくても手応えが残る**ようにする。
--   ⚠ 1ゲージの額は `step` の列に持たせた——**ここが唯一の持ち主**。
--     進みを付ける所（so7_note_progress）も、画面に出す所（so7_get_my_collection）も
--     この列を読む。2か所に数字を書くと必ず食い違う。
create or replace function so7_daily_challenge_of(p_day date)
returns table (slot int, kind text, goal int, reward int, step int)
language sql
immutable
as $$
  with pool as (
    select * from (values
      -- 🔴【続き853】**目標はどれも 7**（ユーザー判断「〇〇を7回とかに縛りませんか？
      --   そうすればリングのゲージの進捗が綺麗です！」）。ホームの輪は7本の弧なので、
      --   7 にそろえると**1回進むごとにちょうど1本灯る**。
      --   ⚠ 変えたのは goal の列だけ。種類も報酬もそのまま。
      --   ⚠ 'win' を 7 にすると「1日に7回勝つ」＝かなり重い。重すぎたら、
      --     **この列の数字を1つ直すだけ**で戻せる（輪は割合から出しているので壊れない）。
      -- n, 種類, 目標, 達成の報酬, 1ゲージごとの報酬
      (0,  'win'::text,         7, 60, 8),
      (1,  'play'::text,        7, 40, 5),
      (2,  'lock'::text,        7, 40, 5),
      (3,  'hand'::text,        7, 40, 5),
      (4,  'arrival'::text,     7, 40, 5),
      (5,  'hand_red'::text,    7, 50, 6),
      (6,  'hand_orange'::text, 7, 50, 6),
      (7,  'hand_yellow'::text, 7, 50, 6),
      (8,  'hand_green'::text,  7, 50, 6),
      (9,  'hand_blue'::text,   7, 50, 6),
      (10, 'hand_pink'::text,   7, 50, 6),
      (11, 'hand_purple'::text, 7, 50, 6)
    ) as t(n, kind, goal, reward, step)
  ), total as (select count(*)::int as c from pool)
  select s.i as slot, p.kind, p.goal, p.reward, p.step
  from generate_series(0, 2) as s(i)
  cross join total
  join pool p on p.n = ((extract(doy from p_day)::int * 5 + s.i) % total.c)
  order by s.i;
$$;
grant execute on function so7_daily_challenge_of(date) to authenticated;

-- 日付が変わったら3つぶんまとめて戻す。⚠ 古い列も今までどおり戻す（まだ残してあるので）。
create or replace function so7_roll_periods()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  insert into so7_user_currency (user_id, balance) values (v_uid, 0)
    on conflict (user_id) do nothing;
  update so7_user_currency
    set daily_challenge_date = current_date,
        daily_challenge_progress = 0,
        daily_challenge_claimed = false,
        daily_progress = array[0, 0, 0],
        daily_claimed = array[false, false, false],
        updated_at = now()
    where user_id = v_uid
      and (daily_challenge_date is null or daily_challenge_date <> current_date);
  update so7_user_currency
    set weekly_start = date_trunc('week', current_date)::date,
        weekly_wins = 0,
        weekly_claimed = 0,
        updated_at = now()
    where user_id = v_uid
      and (weekly_start is null or weekly_start <> date_trunc('week', current_date)::date);
end;
$$;

-- 進みの申告。**3つぜんぶ**を見て、合う種類のスロットだけ進める。
create or replace function so7_note_progress(p_kind text, p_amount int default 1)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  r record;
  v_before int;
  v_after int;
  v_pay int := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    return so7_get_my_collection();
  end if;
  perform so7_roll_periods();
  for r in select * from so7_daily_challenge_of(current_date) loop
    if p_kind = r.kind then
      -- 🔴【続き854】**本当に進んだぶんだけ**払う。目標で頭打ちになった後は 0 になるので、
      --   同じ申告が何度来ても払い過ぎない（`v_after - v_before` が 0 になる）。
      select coalesce(daily_progress[r.slot + 1], 0) into v_before
        from so7_user_currency where user_id = v_uid for update;
      v_after := least(coalesce(v_before, 0) + p_amount, r.goal);
      update so7_user_currency
        set daily_progress = daily_progress[1:r.slot]
              || v_after
              || daily_progress[r.slot + 2:3],
            updated_at = now()
        where user_id = v_uid;
      v_pay := v_pay + greatest(0, v_after - coalesce(v_before, 0)) * coalesce(r.step, 0);
    end if;
  end loop;
  if v_pay > 0 then
    update so7_user_currency
      set balance = balance + v_pay, updated_at = now()
      where user_id = v_uid;
  end if;
  if p_kind = 'win' then
    update so7_user_currency
      set weekly_wins = weekly_wins + p_amount, updated_at = now()
      where user_id = v_uid;
  end if;
  return so7_get_my_collection();
end;
$$;

-- 受け取り。**スロットを指定**する（既定は0＝古いクライアントが引数なしで呼んでも落ちない）。
drop function if exists so7_claim_daily_challenge();
drop function if exists so7_claim_daily_challenge(int);
create or replace function so7_claim_daily_challenge(p_slot int default 0)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_slot int := greatest(0, least(2, coalesce(p_slot, 0)));
  v_goal int;
  v_reward int;
  v_progress int;
  v_claimed boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select goal, reward into v_goal, v_reward
    from so7_daily_challenge_of(current_date) where slot = v_slot;
  select coalesce(daily_progress[v_slot + 1], 0), coalesce(daily_claimed[v_slot + 1], false)
    into v_progress, v_claimed
    from so7_user_currency where user_id = v_uid for update;
  if v_claimed then
    raise exception 'already_claimed';
  end if;
  if v_progress < v_goal then
    raise exception 'not_complete';
  end if;
  update so7_user_currency
    set balance = balance + v_reward,
        daily_claimed = daily_claimed[1:v_slot] || true || daily_claimed[v_slot + 2:3],
        updated_at = now()
    where user_id = v_uid;
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_claim_daily_challenge(int) from public, anon;
grant execute on function so7_claim_daily_challenge(int) to authenticated;

-- 持ち物の返しを **daily = 3件の配列** にする（ほかの欄は1つも変えない）。
create or replace function so7_get_my_collection()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_cur record;
  v_cards jsonb;
  v_daily jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  perform so7_roll_periods();
  select * into v_cur from so7_user_currency where user_id = v_uid;
  select coalesce(jsonb_object_agg(card_id, copies), '{}'::jsonb) into v_cards
    from so7_user_cards where user_id = v_uid and copies > 0;
  select coalesce(jsonb_agg(jsonb_build_object(
           'slot', d.slot, 'kind', d.kind, 'goal', d.goal, 'reward', d.reward,
           'step', d.step,
           'progress', coalesce(v_cur.daily_progress[d.slot + 1], 0),
           'claimed', coalesce(v_cur.daily_claimed[d.slot + 1], false)
         ) order by d.slot), '[]'::jsonb)
    into v_daily
    from so7_daily_challenge_of(current_date) d;
  return jsonb_build_object(
    'balance', coalesce(v_cur.balance, 0),
    'packs', coalesce(v_cur.packs, 0),
    'wildShards', coalesce(v_cur.wild_shards, 0),
    'wildCards', coalesce(v_cur.wild_cards, 0),
    'onlyShards', coalesce(v_cur.only_shards, 0),
    'onlyCards', coalesce(v_cur.only_cards, 0),
    'cards', v_cards,
    'daily', v_daily,
    'weekly', jsonb_build_object(
      'wins', coalesce(v_cur.weekly_wins, 0),
      'claimed', coalesce(v_cur.weekly_claimed, 0),
      'steps', jsonb_build_array(3, 7, 12)
    )
  );
end;
$$;
revoke execute on function so7_get_my_collection() from public;
grant execute on function so7_get_my_collection() to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- 【2026-11-16・続き739・#682】ランクの部屋も「参加できる部屋」の一覧に出す。
--
-- ユーザー判断で「部屋コードで参加」を畳んだ（通常の部屋はパスワードで守れるので要らない）。
-- ところが**合言葉フレンドランク戦だけは部屋コードが唯一の入口**だった——このビューが
-- `and not g.is_ranked` で公開一覧から外していたため。
-- ⇒ 入口を一覧に移す。外していた理由（入口が部屋コードだから）そのものが無くなる。
--
-- 🔴 **そのままでは、通りすがりの人がレートの動く対局に入れてしまう。**
--    ⇒ クライアント側で**ランクの部屋はパスワード必須**にしてある（online-ui.js）。
--      一覧には 🔒🏆 付きで出て、合言葉を知っている人だけが入れる。
-- ⚠ `is_ranked` を列に足すので、一覧の側で 🏆 を出せる。列が増えるだけなので
--    `create or replace view` で安全（既存の列の順番は変えていない）。
-- 🔴【続き739】`create or replace view` は**列を減らせない**（cannot drop columns from view）。
--   このビューはファイル内で何度か定義し直しているので、**毎回 drop してから作る**。
--   ビューはデータを持たない別名なので、落として作り直して安全（権限は下で付け直す）。
drop view if exists so7_games_list;
create or replace view so7_games_list as
select
  g.id, g.name, g.status, g.created_at,
  (p.game_id is not null) as has_password,
  (select count(*) from so7_game_seats s where s.game_id = g.id) as member_count,
  g.is_ranked
from so7_games g
left join so7_game_passwords p on p.game_id = g.id
where g.status = 'open';
grant select on so7_games_list to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- 【2026-11-16・続き742】フレンドリーマッチ「どの山札で遊ぶか」を開始前に決める
--
-- ユーザー要望: 「みんなのマイ山札および公式山札の中から部屋主が選ぶ。そのラインナップは
--   全プレイヤーも見られるようにする。部屋主はランダム方式で選ぶことも選べる。」
--
-- 🔴 なぜ「マイ山札をサーバーへ預ける表」にしなかったか（最初はそう設計しかけた）:
--   マイ山札は**その端末の中（localStorage）**に在る。そして、その人が部屋に居る時は
--   **その端末もそこに在る**。⇒ 個人の持ち物を丸ごとサーバーへ預ける必要はなく、
--   **部屋に出した時だけ**写せばよい。こちらの方が良い点が3つある:
--     ①他人の山札を読む権限が「同じ部屋に居るか」だけで済む（個人の表への他人の read が要らない）
--     ②出すか出さないかを**本人が毎回決められる**（黙って全部見える、にならない）
--     ③端末の中の形をそのまま使えるので、移行も同期も要らない
--
-- 🔴 **レシピの中身（公式ルールに合っているか）は、ここでは検めない。**
--   ここは形だけ見る（配列か・件数・count が 1..7 か）。**本当の検めは山札を組む所
--   ＝ Edge Function（so7-apply-action.ts の deckPoolForCardSet）で行う**。
--   山を組む所が1か所しかないので、そこで弾けば抜け道が無い。2か所で検めると必ずズレる。
-- ═══════════════════════════════════════════════════════════════════════════

-- ── ① 部屋に出された山札（ラインナップ） ──────────────────────────────────
-- 同じ人が複数のマイ山札を出せる（stack_key は端末側のマイ山札のid）。
create table if not exists so7_game_stack_offers (
  game_id text not null references so7_games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  stack_key text not null,
  name text not null,
  card_set text not null default 'remake',
  recipe jsonb not null,                 -- [{"id":"card-xxx","count":7}, ...]
  offered_at timestamptz not null default now(),
  primary key (game_id, user_id, stack_key)
);
alter table so7_game_stack_offers enable row level security;

-- 読める人＝**その部屋に席がある人**（ラインナップは全員に見せる、というユーザー要望どおり）。
drop policy if exists "so7_game_stack_offers_select" on so7_game_stack_offers;
create policy "so7_game_stack_offers_select" on so7_game_stack_offers for select to authenticated
  using (exists (
    select 1 from so7_game_seats s
    where s.game_id = so7_game_stack_offers.game_id and s.user_id = auth.uid()
  ));

-- 書けるのは**自分の行だけ**、しかも**その部屋に席がある間だけ**。
-- （user_id = auth.uid() を with check に入れてあるので、他人の名前では出せない）
drop policy if exists "so7_game_stack_offers_insert" on so7_game_stack_offers;
create policy "so7_game_stack_offers_insert" on so7_game_stack_offers for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from so7_game_seats s
                where s.game_id = so7_game_stack_offers.game_id and s.user_id = auth.uid())
  );
drop policy if exists "so7_game_stack_offers_update" on so7_game_stack_offers;
create policy "so7_game_stack_offers_update" on so7_game_stack_offers for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "so7_game_stack_offers_delete" on so7_game_stack_offers;
create policy "so7_game_stack_offers_delete" on so7_game_stack_offers for delete to authenticated
  using (user_id = auth.uid());

create index if not exists so7_game_stack_offers_game_idx on so7_game_stack_offers (game_id);

-- 🔴【2026-11-24・続き836】箱の絵（蓋にするカードの id）。
-- 続き835 で入れた「マイ山札の箱の絵」は**その端末の localStorage にしか無かった**ので、
-- 他の人の画面では名前だけの無地の箱だった。⇒ 1列足して、部屋の全員に見えるようにする。
-- ⚠ 入るのは**カードの id だけ**（絵の道や URL ではない）。画面側は id をカードの表で
--   引き直して絵の道を作るので、表に無い id は**無地の箱**になる
--   ＝他人が書いた文字列から絵の道を作ることはない（念のため下でも形を検める）。
alter table so7_game_stack_offers add column if not exists skin text;

-- ── ② 部屋主が決めた「この対局の山札」 ────────────────────────────────────
-- 形は3通り:
--   {"mode":"official","cardSet":"remake"}
--   {"mode":"stack","userId":"...","stackKey":"...","name":"...","cardSet":"...","recipe":[...]}
--   {"mode":"random"}                       ← 開始時に下の resolve が1回だけ引いて上書きする
-- ⚠ 列を足すだけなので、既存の対局は null＝今までどおり標準の山で動く。
alter table so7_games add column if not exists deck_choice jsonb;

-- レシピの「形」だけを見る（中身の正しさは Edge Function が見る）。
create or replace function so7_stack_recipe_is_sane(p_recipe jsonb)
returns boolean
language sql
immutable
as $$
  select
    p_recipe is not null
    and jsonb_typeof(p_recipe) = 'array'
    and jsonb_array_length(p_recipe) between 1 and 200
    and not exists (
      select 1 from jsonb_array_elements(p_recipe) e
      where jsonb_typeof(e) <> 'object'
         or e->>'id' is null
         or length(e->>'id') > 120
         or (e->>'count') is null
         or (e->>'count') !~ '^[0-9]+$'
         or (e->>'count')::int < 1
         or (e->>'count')::int > 7
    );
$$;

-- 部屋主＝**その部屋にいちばん早く着席した人**（created_by 等の専用列は無い。
-- so7_create_room が作った直後に本人が着席するので joined_at 最古が部屋主＝online.js と同じ判定）。
create or replace function so7_room_host(p_game_id text)
returns uuid
language sql
stable
as $$
  select user_id from so7_game_seats
  where game_id = p_game_id
  order by joined_at asc, seat asc
  limit 1;
$$;

-- ── ③ 山札を部屋に出す／引っ込める ────────────────────────────────────────
-- ⚠ RLS で足りるが、形の検めを1か所に置きたいので関数にする（画面側は1つ呼ぶだけ）。
-- 🔴 引数が増えたので、古い署名（p_skin の無い5引数）を落としてから作る。
drop function if exists so7_offer_my_stack(text, text, text, text, jsonb);
create or replace function so7_offer_my_stack(
  p_game_id text,
  p_stack_key text,
  p_name text,
  p_card_set text,
  p_recipe jsonb,
  p_skin text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_skin text;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from so7_game_seats where game_id = p_game_id and user_id = v_uid) then
    raise exception 'not_in_room';
  end if;
  if not so7_stack_recipe_is_sane(p_recipe) then
    raise exception 'bad_recipe';
  end if;
  -- 🔴【続き860】1人が出せるのは**1つだけ**（ユーザー判断「マイ山札は1人一つだけ
  --   そこに並べれる」）。それまでは4つまで積めたので、4人が3つずつ出すと12個並んで
  --   部屋主が選べなかった。出し直すと**差し替わる**。
  --   ⚠ 表の主キーは (game_id, user_id, stack_key) のまま——**出す前に自分の他の行を消す**
  --     ので、データとしては1人1行になる。主キーを削る形にすると、既に積まれている行を
  --     消す後始末が要るうえ、このファイルは**全文を流し直しても落ちない**ことを検査して
  --     いる（check-sql-rerun）ので、関数の中で守る方が安い。
  --   ⚠ 1つの関数＝1つのトランザクションなので、消してから入れる間に割り込まれない。
  delete from so7_game_stack_offers
  where game_id = p_game_id and user_id = v_uid and stack_key <> p_stack_key;
  -- 🔴 箱の絵は**他の人の画面で使う値**なので、カードの id に使える形だけ通す。
  --   外れた時は拒まずに null（＝無地の箱）にする——絵が出ないだけで対局には関係ないので、
  --   ここで例外にすると「山札を出せない」という重い失敗に化ける。
  v_skin := nullif(coalesce(p_skin, ''), '');
  if v_skin is not null and v_skin !~ '^[A-Za-z0-9_-]{1,120}$' then
    v_skin := null;
  end if;
  insert into so7_game_stack_offers (game_id, user_id, stack_key, name, card_set, recipe, skin)
  values (p_game_id, v_uid, p_stack_key, left(coalesce(p_name, 'マイ山札'), 40),
          coalesce(p_card_set, 'remake'), p_recipe, v_skin)
  on conflict (game_id, user_id, stack_key) do update
    set name = excluded.name,
        card_set = excluded.card_set,
        recipe = excluded.recipe,
        skin = excluded.skin,
        offered_at = now();
end;
$$;

create or replace function so7_withdraw_my_stack(p_game_id text, p_stack_key text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  delete from so7_game_stack_offers
  where game_id = p_game_id and user_id = v_uid
    and (p_stack_key is null or stack_key = p_stack_key);
end;
$$;

-- ── ④ ラインナップを読む（全員が見られる） ────────────────────────────────
-- ⚠ 「誰の山札か」の名前は **so7_game_seats.display_name** から取る（着席時に写してある）。
--    so7_user_profiles を引きに行くと、本人しか読めない行まで触ることになる。
create or replace function so7_list_stack_offers(p_game_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_rows jsonb;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from so7_game_seats where game_id = p_game_id and user_id = v_uid) then
    raise exception 'not_in_room';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'userId', o.user_id,
           'stackKey', o.stack_key,
           'name', o.name,
           'cardSet', o.card_set,
           'recipe', o.recipe,
           -- 【続き836】箱の絵。古い行は null＝無地の箱（画面側はそれで動く）。
           'skin', o.skin,
           'ownerName', coalesce(s.display_name, 'プレイヤー'),
           'mine', (o.user_id = v_uid)
         ) order by o.offered_at asc), '[]'::jsonb)
    into v_rows
  from so7_game_stack_offers o
  left join so7_game_seats s on s.game_id = o.game_id and s.user_id = o.user_id
  where o.game_id = p_game_id;
  return jsonb_build_object(
    'offers', v_rows,
    'choice', (select deck_choice from so7_games where id = p_game_id),
    'hostId', so7_room_host(p_game_id),
    'iamHost', (so7_room_host(p_game_id) = v_uid)
  );
end;
$$;

-- ── ⑤ 部屋主が決める ──────────────────────────────────────────────────────
create or replace function so7_set_deck_choice(p_game_id text, p_choice jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_mode text := p_choice->>'mode';
  v_status text;
  v_offer so7_game_stack_offers%rowtype;
  v_final jsonb;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if so7_room_host(p_game_id) is distinct from v_uid then raise exception 'not_host'; end if;
  select status into v_status from so7_games where id = p_game_id;
  if v_status is null then raise exception 'game_not_found'; end if;
  -- 🔴 始まった後に山札は変えられない（盤面が食い違う）
  if v_status <> 'open' then raise exception 'already_started'; end if;

  if v_mode = 'official' then
    v_final := jsonb_build_object('mode', 'official',
                                  'cardSet', coalesce(p_choice->>'cardSet', 'remake'));
  elsif v_mode = 'random' then
    v_final := jsonb_build_object('mode', 'random');
  elsif v_mode = 'stack' then
    select * into v_offer from so7_game_stack_offers
    where game_id = p_game_id
      and user_id = (p_choice->>'userId')::uuid
      and stack_key = p_choice->>'stackKey';
    if not found then raise exception 'offer_not_found'; end if;
    v_final := jsonb_build_object(
      'mode', 'stack', 'userId', v_offer.user_id, 'stackKey', v_offer.stack_key,
      'name', v_offer.name, 'cardSet', v_offer.card_set, 'recipe', v_offer.recipe);
  else
    raise exception 'bad_mode';
  end if;

  update so7_games set deck_choice = v_final where id = p_game_id;
  return v_final;
end;
$$;

-- ── ⑥ ランダムを「1回だけ」引いて確定する ────────────────────────────────
-- 🔴 **引くのはサーバー**。部屋主の端末で引くと、理屈の上では引き直せてしまう。
-- 🔴 **何度呼んでも同じ結果**（既に確定していたらそれを返すだけ）。このアプリの乱数の
--    決まりごと（結果を確定値として配る＝docs/game-state-design.md）そのまま。
-- 候補＝ラインナップに出ている山札 ＋ 公式の山札（p_official_sets で画面側が渡す）。
create or replace function so7_resolve_deck_choice(p_game_id text, p_official_sets text[] default array['remake'])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_choice jsonb;
  v_offer so7_game_stack_offers%rowtype;
  v_n int;
  v_pick int;
  v_final jsonb;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from so7_game_seats where game_id = p_game_id and user_id = v_uid) then
    raise exception 'not_in_room';
  end if;
  select deck_choice into v_choice from so7_games where id = p_game_id;
  -- 何も決めていない＝標準の山（今までどおり）
  if v_choice is null then
    return jsonb_build_object('mode', 'official', 'cardSet', 'remake', 'rolled', false);
  end if;
  -- ランダム以外は、もう確定しているのでそのまま返す
  if coalesce(v_choice->>'mode', '') <> 'random' then
    return v_choice || jsonb_build_object('rolled', false);
  end if;

  -- 🔴 引くのは**部屋主だけ**（全員が同時に呼ぶと競るため）。他の人は「まだ」を受け取って待つ。
  if so7_room_host(p_game_id) is distinct from v_uid then
    return jsonb_build_object('mode', 'random', 'pending', true);
  end if;

  v_n := (select count(*) from so7_game_stack_offers where game_id = p_game_id)
       + coalesce(array_length(p_official_sets, 1), 0);
  if v_n <= 0 then
    v_final := jsonb_build_object('mode', 'official', 'cardSet', 'remake');
  else
    v_pick := floor(random() * v_n)::int;  -- 0 .. v_n-1
    if v_pick < coalesce(array_length(p_official_sets, 1), 0) then
      v_final := jsonb_build_object('mode', 'official',
                                    'cardSet', p_official_sets[v_pick + 1]);
    else
      select * into v_offer from so7_game_stack_offers
      where game_id = p_game_id
      order by offered_at asc, stack_key asc
      offset (v_pick - coalesce(array_length(p_official_sets, 1), 0))
      limit 1;
      v_final := jsonb_build_object(
        'mode', 'stack', 'userId', v_offer.user_id, 'stackKey', v_offer.stack_key,
        'name', v_offer.name, 'cardSet', v_offer.card_set, 'recipe', v_offer.recipe);
    end if;
  end if;

  -- 🔴 まだ random のままの時だけ書く（同時に2回来ても、先に書いた方が残る）
  update so7_games set deck_choice = v_final
  where id = p_game_id and coalesce(deck_choice->>'mode', '') = 'random';
  select deck_choice into v_choice from so7_games where id = p_game_id;
  return coalesce(v_choice, v_final) || jsonb_build_object('rolled', true);
end;
$$;

revoke execute on function so7_offer_my_stack(text, text, text, text, jsonb, text) from public;
grant  execute on function so7_offer_my_stack(text, text, text, text, jsonb, text) to authenticated;
revoke execute on function so7_withdraw_my_stack(text, text) from public;
grant  execute on function so7_withdraw_my_stack(text, text) to authenticated;
revoke execute on function so7_list_stack_offers(text) from public;
grant  execute on function so7_list_stack_offers(text) to authenticated;
revoke execute on function so7_set_deck_choice(text, jsonb) from public;
grant  execute on function so7_set_deck_choice(text, jsonb) to authenticated;
revoke execute on function so7_resolve_deck_choice(text, text[]) from public;
grant  execute on function so7_resolve_deck_choice(text, text[]) to authenticated;
revoke execute on function so7_room_host(text) from public;
grant  execute on function so7_room_host(text) to authenticated;

-- ===================================================================================
-- 【続き924】お金の口が「クライアントから渡された金額」をそのまま信じていたのを塞ぐ。
--
-- 🔴🔴 続き923 で CPU戦の記録を入れる途中に数えて見つけた。4件とも authenticated に
--   開いていて、金額・値段が**引数**だった:
--     ・so7_award_cpu_win(p_amount)        … 上限も回数制限も無い（いくらでも・何回でも）
--     ・so7_purchase_item(p_item_key, p_cost) … 値段が引数（0セヴルで何でも買える）
--     ・so7_claim_daily_login_bonus(p_amount) … 1日1回の歯止めはあるが金額は引数
--     ・so7_award_match_currency(..., p_amount, p_winner_bonus) … 1対局1回だが金額は引数
--   ⇒ **金額はサーバーの定数にして、引数から外す。**
--
-- 🔴 引数が変わるので、**古い署名を落としてから作る**（`create or replace` は引数が違えば
--   別の関数として増え、PostgREST の名前付き引数が**どちらを呼ぶか決められずに落ちる**
--   ＝続き836 で踏んだ形）。実行の許し（revoke/grant）も**署名で書く**ので一緒に直す。
--
-- ⚠ 金額を変えたい時は、この節の定数（v_amount / v_bonus / v_daily_cap）だけを直す。
-- ===================================================================================

-- ① CPU戦の勝利報酬。金額は定数、さらに**1日の上限**を付ける。
--   ⚠ CPU戦には対局IDが無い（サーバーは1戦たりとも知らない）ので「1対局1回」が作れない。
--     ⇒ **1日の回数**で歯止めにする。ふつうに遊んで届く数ではない（1戦に数分かかる）。
alter table so7_user_currency add column if not exists cpu_win_date date;
alter table so7_user_currency add column if not exists cpu_win_count int not null default 0;

drop function if exists so7_award_cpu_win(int);
create or replace function so7_award_cpu_win()
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_amount int := 20;      -- 1勝あたり（クライアントからは指定できない）
  v_daily_cap int := 20;   -- 1日に報酬が出る勝利数の上限
  v_date date;
  v_count int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select cpu_win_date, cpu_win_count into v_date, v_count
    from so7_user_currency where user_id = v_uid for update;
  if v_date is null or v_date <> current_date then
    v_count := 0; -- 日が変わったら数え直す
  end if;
  if v_count >= v_daily_cap then
    return 0; -- 上限に達している（遊ぶのは止めない。報酬が出ないだけ）
  end if;
  insert into so7_user_currency (user_id, balance, cpu_win_date, cpu_win_count, updated_at)
  values (v_uid, v_amount, current_date, 1, now())
  on conflict (user_id) do update
    set balance = so7_user_currency.balance + v_amount,
        cpu_win_date = current_date,
        cpu_win_count = v_count + 1,
        updated_at = now();
  return v_amount;
end;
$$;
revoke execute on function so7_award_cpu_win() from public, anon;
grant execute on function so7_award_cpu_win() to authenticated;

-- ② ログインボーナス。1日1回の歯止めはそのまま、金額だけ定数にする。
-- 🔴🔴【2026-12-06・続き1016】**ここがこの関数の唯一の定義**（上の古い区画からは消した）。
--   ⚠ **署名の `p_amount` は残す。中身では使わない。** 利用者の端末のキャッシュに生きて
--     いるアプリが `{ p_amount: 20 }` を渡して呼ぶ（続き1004 でそう縛った）ので、引数を
--     取り上げると**その端末でボーナスが丸ごと出なくなる**（続き423 の教訓）。引数を
--     無視すれば、続き924 の守り（金額はサーバーの定数）は保たれるし、**引数を渡さない
--     呼び方でも通る**（既定値があるので）＝新旧どちらのアプリでも動く。
--   ⚠ 古い2つの署名を**両方**落としてから作る（本番には () と (int) の両方が在る）。
--   ⚠ 連続ログイン日数（#953・続き1003）の数え方もここへ移した。
drop function if exists so7_claim_daily_login_bonus();
drop function if exists so7_claim_daily_login_bonus(int);
create or replace function so7_claim_daily_login_bonus(p_amount int default 20)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_amount int := 20;  -- 🔴 金額はここだけ。p_amount は**見ない**（続き924）。
  v_last date;
  v_streak int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select last_daily_bonus_date into v_last from so7_user_currency where user_id = v_uid for update;
  if v_last is not null and v_last = current_date then
    return 0;
  end if;
  -- 【#953・続き1003】連続ログイン日数。**昨日もらっていれば +1、そうでなければ 1 に戻す。**
  --   ⚠ 返り値は今までどおり **int（もらえた額）のまま**（返り値の形を変えると、古い版の
  --     アプリでボーナスが出なくなる）。連続日数は so7_get_daily_bonus_streak で読む。
  --   ⚠ 1日1回しかここへ来ない（上の current_date の門）ので、二重に数えることはない。
  v_streak := case when v_last is not null and v_last = current_date - 1
                then coalesce((select daily_bonus_streak from so7_user_currency where user_id = v_uid), 0) + 1
                else 1 end;
  insert into so7_user_currency (user_id, balance, last_daily_bonus_date, daily_bonus_streak, updated_at)
  values (v_uid, v_amount, current_date, v_streak, now())
  on conflict (user_id) do update
    set balance = so7_user_currency.balance + v_amount,
        last_daily_bonus_date = current_date,
        daily_bonus_streak = v_streak,
        updated_at = now();
  return v_amount;
end;
$$;
revoke execute on function so7_claim_daily_login_bonus(int) from public, anon;
grant execute on function so7_claim_daily_login_bonus(int) to authenticated;

-- ③ 対局の報酬。1対局1回の歯止めはそのまま、金額だけ定数にする。
--   ⚠ クライアントは元から p_game_id と p_winner_seat しか渡していないので、**呼び方は変わらない**。
drop function if exists so7_award_match_currency(text, int, text, int);
create or replace function so7_award_match_currency(p_game_id text, p_winner_seat text default null)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_amount int := 50;   -- 対局終了ごと（クライアントからは指定できない）
  v_bonus int := 30;    -- 勝者の上乗せ
  v_already boolean;
  r record;
  v_grant int;
  v_my_grant int := 0;
  v_my_seat text;
begin
  select currency_awarded into v_already from so7_games where id = p_game_id for update;
  if v_already is null then
    raise exception 'game_not_found';
  end if;
  select seat into v_my_seat from so7_game_seats where game_id = p_game_id and user_id = auth.uid();
  if v_already then
    -- 既に他クライアントが付与済み。残高は変えず、演出のために「本来いくら受け取ったか」を返す。
    if v_my_seat is null then
      return 0;
    end if;
    return v_amount + case when v_my_seat = p_winner_seat then v_bonus else 0 end;
  end if;
  for r in select user_id, seat from so7_game_seats where game_id = p_game_id loop
    v_grant := v_amount + case when r.seat = p_winner_seat then v_bonus else 0 end;
    insert into so7_user_currency (user_id, balance, updated_at)
    values (r.user_id, v_grant, now())
    on conflict (user_id) do update
      set balance = so7_user_currency.balance + v_grant, updated_at = now();
    if r.user_id = auth.uid() then
      v_my_grant := v_grant;
    end if;
  end loop;
  -- 対局が終わったので status を finished にする（currency_awarded と同じ「1ゲーム1回」の
  -- タイミング）。終わった対局が「続きから」の一覧に残り続けないため（#77）。
  update so7_games set currency_awarded = true, status = 'finished' where id = p_game_id;
  return v_my_grant;
end;
$$;
revoke execute on function so7_award_match_currency(text, text) from public, anon;
grant execute on function so7_award_match_currency(text, text) to authenticated;

-- ④ ショップの購入。**値段をサーバーに置く**（引数の値段を信じていた＝0で買えた）。
--   ⚠ 値段の表そのものはアプリ側（piece-skins.js 等が唯一の正）なので、ここは**その写し**。
--     食い違うと「買えるのに値段が違う」になるので、`tools/gen-shop-prices.mjs` が
--     毎回突き合わせる（--write で書き直す）。**手で直さない。**
--   ⚠ クライアントはこの表を読まない（読む必要が無い）ので、ポリシーを1つも作らない
--     ＝RLS有効＋ポリシー無し＝SECURITY DEFINER の関数からしか見えない。
create table if not exists so7_shop_prices (
  item_key text primary key,
  cost int not null check (cost >= 0)
);
alter table so7_shop_prices enable row level security;

-- BEGIN so7_shop_prices seed (tools/gen-shop-prices.mjs が書く。手で直さない)
insert into so7_shop_prices (item_key, cost) values
  ('avatar:avatar-blue-ice-sea-king', 200),
  ('avatar:avatar-green-forest-king', 200),
  ('avatar:avatar-orange-fox-king', 200),
  ('avatar:avatar-pink-queen', 200),
  ('avatar:avatar-purple-elder-queen', 200),
  ('avatar:avatar-red-king', 200),
  ('avatar:avatar-yellow-light-king', 200),
  ('background:blue', 300),
  ('background:world', 0),
  ('card-back:0', 0),
  ('card-back:1', 80),
  ('card-back:10', 80),
  ('card-back:11', 80),
  ('card-back:2', 80),
  ('card-back:3', 80),
  ('card-back:4', 80),
  ('card-back:5', 80),
  ('card-back:6', 80),
  ('card-back:7', 80),
  ('card-back:8', 80),
  ('card-back:9', 80),
  ('mydeck-extra-slots', 100),
  ('pet:cubit', 300),
  ('pet:kii', 300),
  ('pet:morira', 300),
  ('pet:moya', 300),
  ('pet:noxael', 300),
  ('pet:poyon', 300),
  ('pet:rubel', 300),
  ('piece-deco:butterfly', 250),
  ('piece-deco:cat', 250),
  ('piece-deco:circle', 250),
  ('piece-deco:cloud', 250),
  ('piece-deco:crown', 150),
  ('piece-deco:flag', 250),
  ('piece-deco:halo', 150),
  ('piece-deco:hat', 150),
  ('piece-deco:ribbon', 150),
  ('piece-deco:satellite', 250),
  ('piece-deco:swords', 250),
  ('piece-deco:wings', 250),
  ('piece-skin:0', 0),
  ('piece-skin:1', 80),
  ('piece-skin:10', 80),
  ('piece-skin:12', 120),
  ('piece-skin:13', 120),
  ('piece-skin:14', 120),
  ('piece-skin:15', 150),
  ('piece-skin:16', 150),
  ('piece-skin:17', 150),
  ('piece-skin:18', 150),
  ('piece-skin:19', 150),
  ('piece-skin:2', 80),
  ('piece-skin:20', 150),
  ('piece-skin:21', 150),
  ('piece-skin:22', 150),
  ('piece-skin:3', 80),
  ('piece-skin:4', 80),
  ('piece-skin:5', 80),
  ('piece-skin:6', 80),
  ('piece-skin:7', 80),
  ('piece-skin:8', 120),
  ('piece-skin:9', 120),
  ('piece-trail:comet', 250),
  ('piece-trail:ink', 150),
  ('piece-trail:ripple', 150),
  ('piece-trail:seven', 250),
  ('piece-trail:shards', 250),
  ('piece-trail:stars', 250),
  ('piece-trail:steps', 150),
  ('piece-trail:weave', 150),
  ('playmat:black', 60),
  ('playmat:black-aged', 100),
  ('playmat:blue', 80),
  ('playmat:blue-aged', 100),
  ('playmat:blue-old', 100),
  ('playmat:green', 80),
  ('playmat:green-aged', 100),
  ('playmat:orange', 80),
  ('playmat:orange-aged', 100),
  ('playmat:pink', 80),
  ('playmat:pink-aged', 100),
  ('playmat:purple', 80),
  ('playmat:purple-aged', 100),
  ('playmat:red', 80),
  ('playmat:red-aged', 100),
  ('playmat:white', 0),
  ('playmat:white-aged', 100),
  ('playmat:white-old', 100),
  ('playmat:yellow', 80),
  ('playmat:yellow-aged', 100)
on conflict (item_key) do update set cost = excluded.cost;
-- END so7_shop_prices seed

drop function if exists so7_purchase_item(text, int);
create or replace function so7_purchase_item(p_item_key text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_balance int;
  v_cost int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select cost into v_cost from so7_shop_prices where item_key = p_item_key;
  if v_cost is null then
    raise exception 'unknown_item'; -- 値段を知らない物は売らない
  end if;
  if exists (select 1 from so7_user_unlocks where user_id = v_uid and item_key = p_item_key) then
    raise exception 'already_owned';
  end if;
  select balance into v_balance from so7_user_currency where user_id = v_uid for update;
  if v_balance is null then
    v_balance := 0;
  end if;
  if v_balance < v_cost then
    raise exception 'insufficient_balance';
  end if;
  insert into so7_user_currency (user_id, balance, updated_at)
  values (v_uid, -v_cost, now())
  on conflict (user_id) do update
    set balance = so7_user_currency.balance - v_cost, updated_at = now();
  insert into so7_user_unlocks (user_id, item_key) values (v_uid, p_item_key);
end;
$$;
revoke execute on function so7_purchase_item(text) from public, anon;
grant execute on function so7_purchase_item(text) to authenticated;

-- ⑤【続き924】進捗の申告から **p_amount を外した**。
--   デイリーの進みは goal で頭打ちになるので払い過ぎは起きなかったが、
--   **weekly_wins は頭打ちが無く**（`weekly_wins + p_amount`）、1回の申告で週の勝ち数を
--   いくらでも増やせた＝週の報酬（パック）をただで取れた。
--   ⚠ どの呼び出し元も 1 しか渡していなかったので、**引数ごと外す**のが素直。
--   ⚠ 残る穴: 申告そのものは**何度でも呼べる**（CPU戦には対局IDが無いので「1対局1回」が作れない）。
--     ただし週の報酬の段は 3/7/12 で頭打ちなので、増やしても意味が出るのはそこまで。
drop function if exists so7_note_progress(text, int);
create or replace function so7_note_progress(p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  r record;
  v_before int;
  v_after int;
  v_pay int := 0;
  p_amount int := 1;   -- 【続き924】クライアントからは指定できない（1回の申告＝1）
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    return so7_get_my_collection();
  end if;
  perform so7_roll_periods();
  for r in select * from so7_daily_challenge_of(current_date) loop
    if p_kind = r.kind then
      -- 🔴【続き854】**本当に進んだぶんだけ**払う。目標で頭打ちになった後は 0 になるので、
      --   同じ申告が何度来ても払い過ぎない（`v_after - v_before` が 0 になる）。
      select coalesce(daily_progress[r.slot + 1], 0) into v_before
        from so7_user_currency where user_id = v_uid for update;
      v_after := least(coalesce(v_before, 0) + p_amount, r.goal);
      update so7_user_currency
        set daily_progress = daily_progress[1:r.slot]
              || v_after
              || daily_progress[r.slot + 2:3],
            updated_at = now()
        where user_id = v_uid;
      v_pay := v_pay + greatest(0, v_after - coalesce(v_before, 0)) * coalesce(r.step, 0);
    end if;
  end loop;
  if v_pay > 0 then
    update so7_user_currency
      set balance = balance + v_pay, updated_at = now()
      where user_id = v_uid;
  end if;
  if p_kind = 'win' then
    update so7_user_currency
      set weekly_wins = weekly_wins + p_amount, updated_at = now()
      where user_id = v_uid;
  end if;
  return so7_get_my_collection();
end;
$$;
revoke execute on function so7_note_progress(text) from public, anon;
grant execute on function so7_note_progress(text) to authenticated;

-- ============================================================================
-- 【続き939・2026-12-01】不具合報告のお礼に**セヴルを付ける**
--   ユーザー指示「**私以外のバグ報告には解決したらお礼を送ろう！ セヴルもプレゼントしよう！**」
--
-- 🔴 **金額は引数で受けない**（続き924 で5つの口から外したばかりの決まりを破らない）。
--   ここの定数 v_per が唯一の正。調整する時はこの数字だけを変える。
--
-- 🔴 **お礼を見た記録（thanked_at）を付ける所でそのまま配る。** 新しい表も新しい口も要らず、
--   「1つの報告につき1回だけ」が **thanked_at is null** の一行で守られる
--   （別の口にすると、二重取りを防ぐ仕掛けをもう一つ作ることになる）。
--
-- ⚠ 1回の上限は **50件ぶん**（so7_get_my_fixed_bug_reports が 50 で切っているため）。
--   溜めていた人には一度にまとまって入るが、どれも本当に直した報告なので筋は通る。
--
-- ⚠ 返り値を integer から jsonb へ変えた（配った額も返したいので）。**引数は同じなので、
--   古い定義を先に落とす**——落とさないと同じ名前の関数が2つ並び、PostgREST が
--   どちらを呼ぶか決められずに落ちる（続き836 で踏んだ形）。
-- ⚠ 流すまでの間は、クライアントが**数（integer）が返ってきた時も受け取れる**ようにしてある
--   （お礼は今までどおり出て、セヴルの行だけ出ない）。
-- ============================================================================

drop function if exists so7_ack_bug_report(bigint[]);

create or replace function so7_ack_bug_report(p_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_per int := 50;   -- 🔴 1件あたりのお礼（ここが唯一の正。対局1回の報酬と同じ額）
  n integer;
  v_sevre int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  update so7_bug_reports
     set thanked_at = now()
   where id = any(coalesce(p_ids, '{}'::bigint[]))
     and user_id = v_uid
     and thanked_at is null;
  get diagnostics n = row_count;
  v_sevre := n * v_per;
  if v_sevre > 0 then
    insert into so7_user_currency (user_id, balance, updated_at)
    values (v_uid, v_sevre, now())
    on conflict (user_id) do update
      set balance = so7_user_currency.balance + v_sevre,
          updated_at = now();
  end if;
  return jsonb_build_object('n', n, 'sevre', v_sevre);
end;
$$;
revoke execute on function so7_ack_bug_report(bigint[]) from public, anon;
grant execute on function so7_ack_bug_report(bigint[]) to authenticated;

-- ============================================================================
-- 【続き942・2026-12-02】カードの感想のお礼（セヴル）
--   ユーザー案「リメイク＋クラファン限定山札を積極的にプレイして感想をもらう仕組みを
--   つくりませんか？ゲーム終了時に任意のカードに感想をもらうみたいな！」
--
-- 🔴 **金額は引数で受けない**（続き924 で5つの口から外した決まりを破らない）。
--   ここの定数 v_per が唯一の正。調整する時はこの数字だけを変える。
-- 🔴 **1日1回**。感想そのものは何度でも送れるが、お礼は1日1回だけ（濫用の的にしない）。
--   ⚠ 日付は **UTC**。アプリの他の1日1回（ログインボーナス・CPU勝利）と同じ数え方にそろえる
--     （ここだけ別の日付の切り方にすると、人によって2回取れる日ができる）。
-- 🔴 **1日1回の判定を insert の中でやる**（読んでから書くと、2回続けて押された時に
--   両方とも「まだ今日もらっていない」と読んで**二重に配る**）。
--   ⇒ on conflict do update ... where で、**日付が今日でない行だけ**を更新し、
--     更新できたか（row_count）で配ったかを決める。1つの文なので割り込まれない。
-- ⚠ 感想の中身はこの関数を通らない（不具合報告の道でそのまま入る）。ここは**お礼だけ**。
--   ⇒ 中身で金額を変えようとしない。変えると「長く書くほど儲かる」になる。
-- ============================================================================

alter table if exists so7_user_currency
  add column if not exists card_feedback_date date;

create or replace function so7_award_card_feedback()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_per int := 30;   -- 🔴 1日あたりのお礼（ここが唯一の正）
  v_today date := (now() at time zone 'utc')::date;
  n integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  insert into so7_user_currency (user_id, balance, card_feedback_date, updated_at)
  values (v_uid, v_per, v_today, now())
  on conflict (user_id) do update
    set balance = so7_user_currency.balance + v_per,
        card_feedback_date = v_today,
        updated_at = now()
    where so7_user_currency.card_feedback_date is distinct from v_today;
  get diagnostics n = row_count;
  return jsonb_build_object('sevre', case when n > 0 then v_per else 0 end);
end;
$$;
revoke execute on function so7_award_card_feedback() from public, anon;
grant execute on function so7_award_card_feedback() to authenticated;

-- ============================================================================
-- 【続き1014】対戦のカルテ（so7_match_health）
--
-- ユーザー要望「オンライン対戦で不具合があっても報告されない方もいる。対戦ログを必ず
-- 収集してしばらく毎回チェックするのはどう？」への答え。
--
-- 🔴🔴 **行動ログの全文は集めない。** 1試合4席ぶんで13万字＝1件最大0.7MB
--   （BUG_TOTAL_BYTES_MAX）。1日20試合で月400MB ＝ Supabase の枠（500MB）を食い潰す。
--   ⇒ ここに入るのは **「困った印が何回立ったか」の数だけ**（1行 1〜2KB）。
--
-- 🔴 **手札の中身・カード名・盤面は1つも入らない。** 入るのは印の名前と件数・秒数だけ
--   （src/match-health.js のコメント参照）。集めてしまった物は戻せないので、
--   広げるのは後からでもできる形にしておく。
--
-- ⚠ SELECT ポリシーは**作らない**（書いた本人にも読めない）。管理者は下の
--   SECURITY DEFINER 関数から読む＝so7_bug_reports とまったく同じ作り。
-- ⚠ 14日より古い行は、書き込みのついでに（まれに）自分で掃除する。
--   ログは古くなると値打ちが無いのに容量だけ食う。
-- ============================================================================
create table if not exists so7_match_health (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  game_id bigint,
  seat text,
  mode text,
  ended text,
  players int,
  turns int,
  secs int,
  signals jsonb not null default '{}'::jsonb,
  signal_count int not null default 0,
  errors int not null default 0,
  last_error text,
  longest_gap_secs int,
  app_version text,
  device text,
  log_lines int
);
alter table so7_match_health enable row level security;
-- 怪しい試合だけを拾う一覧が速いように（triage はここしか見ない）。
create index if not exists so7_match_health_suspicious_idx
  on so7_match_health (created_at desc) where signal_count > 0 or errors > 0;

-- 直接の INSERT は許さない（下の関数だけが書ける）。
-- ⚠ ポリシーを1つも作らなければ、RLS が有効な表は anon/authenticated から読み書きできない。

-- 書き込みの口。🔴 **引数は jsonb 1つだけ**にした——続き1004 で
-- 「create or replace function で引数を変えるのは置き換えではなく追加」を踏んだので、
-- 欄を足す時に**署名を変えなくて済む形**にしておく（同じ名前が2つになる事故を構造で防ぐ）。
drop function if exists so7_submit_match_health(jsonb);
create or replace function so7_submit_match_health(p_card jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_signals jsonb := coalesce(p_card -> 'signals', '{}'::jsonb);
begin
  -- 🔴 いたずらで巨大な jsonb を押し込まれないように、ここで断つ
  --   （印は多くても数十種類。これより多ければ中身を捨てて件数だけ残す）。
  if (select count(*) from jsonb_object_keys(v_signals)) > 64 then
    v_signals := '{"too_many": 1}'::jsonb;
  end if;
  insert into so7_match_health (
    user_id, game_id, seat, mode, ended, players, turns, secs,
    signals, signal_count, errors, last_error, longest_gap_secs, app_version, device, log_lines
  ) values (
    auth.uid(),
    nullif(p_card ->> 'gameId', '')::bigint,
    left(coalesce(p_card ->> 'seat', ''), 4),
    left(coalesce(p_card ->> 'mode', ''), 16),
    left(coalesce(p_card ->> 'ended', ''), 16),
    nullif(p_card ->> 'players', '')::int,
    nullif(p_card ->> 'turns', '')::int,
    nullif(p_card ->> 'secs', '')::int,
    v_signals,
    coalesce(nullif(p_card ->> 'signalCount', '')::int, 0),
    coalesce(nullif(p_card ->> 'errors', '')::int, 0),
    left(coalesce(p_card ->> 'lastError', ''), 64),
    nullif(p_card ->> 'longestGapSecs', '')::int,
    left(coalesce(p_card ->> 'appVersion', ''), 32),
    left(coalesce(p_card ->> 'device', ''), 64),
    nullif(p_card ->> 'logLines', '')::int
  );
  -- まれに掃除する（毎回やると書き込みが重くなる）。
  if random() < 0.02 then
    delete from so7_match_health where created_at < now() - interval '14 days';
  end if;
end;
$$;
-- ⚠ anon にも開ける（試遊の入口＝?trial はログインしない。so7_bug_reports と同じ判断で、
--   「届かない方が痛い」側に倒す。公開鍵があれば行を増やせるトレードオフは承知の上で、
--   SELECT が無いので情報は漏れない・1行が小さい・14日で消える）。
revoke execute on function so7_submit_match_health(jsonb) from public;
grant execute on function so7_submit_match_health(jsonb) to anon, authenticated;

-- 管理者だけが読める一覧。既定では**怪しい試合だけ**（triage はこれしか見ない）。
drop function if exists so7_get_admin_match_health(int, boolean);
create or replace function so7_get_admin_match_health(p_limit int default 100, p_only_suspicious boolean default true)
returns table (
  id bigint,
  created_at timestamptz,
  display_name text,
  game_id bigint,
  seat text,
  mode text,
  ended text,
  players int,
  turns int,
  secs int,
  signals jsonb,
  signal_count int,
  errors int,
  last_error text,
  longest_gap_secs int,
  app_version text,
  device text,
  log_lines int
)
language sql
security definer
set search_path = public
as $$
  select h.id, h.created_at, p.display_name,
         h.game_id, h.seat, h.mode, h.ended, h.players, h.turns, h.secs,
         h.signals, h.signal_count, h.errors, h.last_error, h.longest_gap_secs,
         h.app_version, h.device, h.log_lines
  from so7_match_health h
  left join so7_user_profiles p on p.user_id = h.user_id
  where (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
    and (not p_only_suspicious or h.signal_count > 0 or h.errors > 0)
  order by h.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 500))
$$;
revoke execute on function so7_get_admin_match_health(int, boolean) from public, anon;
grant execute on function so7_get_admin_match_health(int, boolean) to authenticated;

-- 管理者向けの「ざっくり何試合ぶん溜まったか」。怪しい率が読めると、しばらく見る判断がしやすい。
drop function if exists so7_get_admin_match_health_summary(int);
create or replace function so7_get_admin_match_health_summary(p_days int default 14)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select case
    when (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
    then jsonb_build_object(
      'matches', count(*),
      'suspicious', count(*) filter (where signal_count > 0 or errors > 0),
      'errors', count(*) filter (where errors > 0),
      'left', count(*) filter (where ended = 'left'),
      'oldest', min(created_at),
      'newest', max(created_at)
    )
    else jsonb_build_object('error', 'not_admin')
  end
  from so7_match_health
  where created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 14), 90)))
$$;
revoke execute on function so7_get_admin_match_health_summary(int) from public, anon;
grant execute on function so7_get_admin_match_health_summary(int) to authenticated;

-- ────────────────────────────────────────────────────────────────────────────
-- 【続き1015】**怪しい対局だけ、行動ログの全文も添える**（ユーザー判断）。
--
-- 🔴 なぜ要るか: 「効果が正しく動かなかった」種類の不具合は、**その時どのカードがどこに
--   あったか**が分からないと原因が特定できない。#993（志炎者が毎回不発）では、
--   オンラインで相手の手札がこちら側からマスクされているために、続き990 で
--   **「仕様どおり」と誤った結論**を出した——決め手は手札そのものだった。
-- ⚠ 手札は**観戦の「すべて見える」（so7_game_tokens_all）でもともと誰でも見られる**ので、
--   ここで新しく見えるようになるものは無い（お知らせにもそう書いた）。
-- ⚠ 添えるのは **印が1件でも立った対局**と**勝敗が決まらないまま終わった対局**だけ。
--   ふつうに遊べた対局は件数だけ（全部に添えると月400MB＝続き1014 の計算）。
-- ⚠ 14日で消えるのは今までどおり（上の掃除がこの列も一緒に落とす）。
-- ────────────────────────────────────────────────────────────────────────────
alter table so7_match_health add column if not exists action_log text;
alter table so7_match_health add column if not exists log_bytes int;

-- 書き込みの口を作り直す（🔴 引数は jsonb 1つのままなので**署名は変わらない**
-- ＝続き1004 の「同じ名前が2つ」事故は構造的に起きない）。
drop function if exists so7_submit_match_health(jsonb);
create or replace function so7_submit_match_health(p_card jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_signals jsonb := coalesce(p_card -> 'signals', '{}'::jsonb);
  v_log text := nullif(p_card ->> 'actionLog', '');
begin
  -- 🔴 いたずらで巨大な jsonb を押し込まれないように、ここで断つ
  --   （印は多くても数十種類。これより多ければ中身を捨てて件数だけ残す）。
  if (select count(*) from jsonb_object_keys(v_signals)) > 64 then
    v_signals := '{"too_many": 1}'::jsonb;
  end if;
  -- 🔴 ログの大きさもサーバー側でもう一度断つ（アプリ側は 150KB で切っているが、
  --   公開鍵があれば誰でもこの口を叩けるので、受け口で守らないと意味が無い）。
  if v_log is not null and length(v_log) > 120000 then
    v_log := right(v_log, 120000);
  end if;
  insert into so7_match_health (
    user_id, game_id, seat, mode, ended, players, turns, secs,
    signals, signal_count, errors, last_error, longest_gap_secs, app_version, device, log_lines,
    action_log, log_bytes
  ) values (
    auth.uid(),
    nullif(p_card ->> 'gameId', '')::bigint,
    left(coalesce(p_card ->> 'seat', ''), 4),
    left(coalesce(p_card ->> 'mode', ''), 16),
    left(coalesce(p_card ->> 'ended', ''), 16),
    nullif(p_card ->> 'players', '')::int,
    nullif(p_card ->> 'turns', '')::int,
    nullif(p_card ->> 'secs', '')::int,
    v_signals,
    coalesce(nullif(p_card ->> 'signalCount', '')::int, 0),
    coalesce(nullif(p_card ->> 'errors', '')::int, 0),
    left(coalesce(p_card ->> 'lastError', ''), 64),
    nullif(p_card ->> 'longestGapSecs', '')::int,
    left(coalesce(p_card ->> 'appVersion', ''), 32),
    left(coalesce(p_card ->> 'device', ''), 64),
    nullif(p_card ->> 'logLines', '')::int,
    v_log,
    nullif(p_card ->> 'logBytes', '')::int
  );
  -- まれに掃除する（毎回やると書き込みが重くなる）。
  if random() < 0.02 then
    delete from so7_match_health where created_at < now() - interval '14 days';
  end if;
end;
$$;
revoke execute on function so7_submit_match_health(jsonb) from public;
grant execute on function so7_submit_match_health(jsonb) to anon, authenticated;

-- 一覧を作り直す（**ログの中身は返さない**。続き782 の教訓＝一覧で大きい列を作ると
-- 件数が増えた時に statement timeout で一覧ごと開けなくなる。在るかどうかだけ返す）。
drop function if exists so7_get_admin_match_health(int, boolean);
create or replace function so7_get_admin_match_health(p_limit int default 100, p_only_suspicious boolean default true)
returns table (
  id bigint,
  created_at timestamptz,
  display_name text,
  game_id bigint,
  seat text,
  mode text,
  ended text,
  players int,
  turns int,
  secs int,
  signals jsonb,
  signal_count int,
  errors int,
  last_error text,
  longest_gap_secs int,
  app_version text,
  device text,
  log_lines int,
  log_bytes int
)
language sql
security definer
set search_path = public
as $$
  select h.id, h.created_at, p.display_name,
         h.game_id, h.seat, h.mode, h.ended, h.players, h.turns, h.secs,
         h.signals, h.signal_count, h.errors, h.last_error, h.longest_gap_secs,
         h.app_version, h.device, h.log_lines, h.log_bytes
  from so7_match_health h
  left join so7_user_profiles p on p.user_id = h.user_id
  where (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
    and (not p_only_suspicious or h.signal_count > 0 or h.errors > 0 or h.ended = 'left')
  order by h.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 500))
$$;
revoke execute on function so7_get_admin_match_health(int, boolean) from public, anon;
grant execute on function so7_get_admin_match_health(int, boolean) to authenticated;

-- ログの全文は**1件ずつ**取りに行く（一覧と分ける＝続き782 とまったく同じ作り）。
drop function if exists so7_get_admin_match_health_log(bigint);
create or replace function so7_get_admin_match_health_log(p_id bigint)
returns text
language sql
security definer
set search_path = public
as $$
  select case
    when (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
    then h.action_log
    else null
  end
  from so7_match_health h
  where h.id = p_id
$$;
revoke execute on function so7_get_admin_match_health_log(bigint) from public, anon;
grant execute on function so7_get_admin_match_health_log(bigint) to authenticated;

-- 集計にも「ログが添えられた件数」を足す（容量の見通しが立つように）。
drop function if exists so7_get_admin_match_health_summary(int);
create or replace function so7_get_admin_match_health_summary(p_days int default 14)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select case
    when (auth.jwt() ->> 'email') in ('asobuzz.asobazunihairarenai@gmail.com','shogoshogo0929@gmail.com')
    then jsonb_build_object(
      'matches', count(*),
      'suspicious', count(*) filter (where signal_count > 0 or errors > 0 or ended = 'left'),
      'errors', count(*) filter (where errors > 0),
      'left', count(*) filter (where ended = 'left'),
      'withLog', count(*) filter (where action_log is not null),
      'logMB', round(coalesce(sum(log_bytes), 0) / 1048576.0, 2),
      'oldest', min(created_at),
      'newest', max(created_at)
    )
    else jsonb_build_object('error', 'not_admin')
  end
  from so7_match_health
  where created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 14), 90)))
$$;
revoke execute on function so7_get_admin_match_health_summary(int) from public, anon;
grant execute on function so7_get_admin_match_health_summary(int) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- 【2026-12-06・続き1016】🔴 **ランダムのランク戦の部屋に、通りすがりの人が入れていた。**
--
-- ユーザー判断「ランク戦は観戦不可に！ランク戦の部屋もどこにも表示されないようにしては？」
-- を調べて出てきた実害:
--   so7_ranked_create_match が作る部屋は status='open' / is_ranked=true / **パスワード無し**。
--   so7_games_list は status='open' しか見ていないので、あの部屋は**公開の部屋一覧に
--   「🏆 ランク戦」として出ていて**、しかも so7_join_room に**ランクの守りも席数の守りも
--   無い**（席数はクライアントが member_count で見ているだけ）ので、**押せば入れた**。
--   ⇒ レートの動く対局に知らない人が3人目として混ざれる。
--
-- 直し方の決め: **「ランクなのにパスワードが無い部屋」＝マッチングが作った部屋**。
--   合言葉フレンドランク戦の部屋は**パスワード必須**（続き739。so7_create_room が部屋と
--   パスワードを**同じトランザクションで**入れるので、無い瞬間が無い）＝あちらは今までどおり
--   一覧に 🏆🔒 で出る（**あの一覧が唯一の入口**なので、消すと作っても誰も入れない）。
--   ⚠ 部屋のidの形（'r_' で始まる）で見分ける手もあるが、**名前の付け方に頼る**ので採らない。
--
-- ⚠ ビューは列を減らせないので毎回 drop してから作る（このファイルの既存の作法）。
drop view if exists so7_games_list;
create or replace view so7_games_list as
select
  g.id, g.name, g.status, g.created_at,
  (p.game_id is not null) as has_password,
  (select count(*) from so7_game_seats s where s.game_id = g.id) as member_count,
  g.is_ranked
from so7_games g
left join so7_game_passwords p on p.game_id = g.id
where g.status = 'open'
  -- 続き1016: ランクなのにパスワードが無い部屋＝マッチングの部屋は一覧に出さない。
  and (not g.is_ranked or p.game_id is not null);
grant select on so7_games_list to authenticated;

-- so7_join_room に守りを足す（**一覧から消すだけでは足りない**＝部屋のidを知っていれば
-- 直接叩けるので、観戦のビューを直した時とまったく同じ理屈）。引数も戻り値も変えていない
-- ので、これは**置き換え**（続き1004 の「引数を変えると同じ名前が2つになる」事故にならない）。
create or replace function so7_join_room(p_game_id text, p_password_attempt text default null)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  stored_hash text;
  profile record;
begin
  -- 既に自分の座席がある場合はそのまま成功扱い（途中から再開できるように）。
  -- 🔴 マッチングで席を与えられた本人はここで返るので、下の守りには当たらない。
  if exists (select 1 from so7_game_seats where game_id = p_game_id and user_id = auth.uid()) then
    return;
  end if;

  -- 🔴【続き1016】ランダムのランク戦の部屋（＝ランクなのにパスワードが無い部屋）には、
  -- マッチングで席を与えられた人以外は入れない。
  if exists (
    select 1 from so7_games g
    where g.id = p_game_id and g.is_ranked
      and not exists (select 1 from so7_game_passwords gp where gp.game_id = g.id)
  ) then
    raise exception 'ranked_match_room';
  end if;

  select password_hash into stored_hash from so7_game_passwords where game_id = p_game_id;
  if stored_hash is not null then
    if p_password_attempt is null or crypt(p_password_attempt, stored_hash) <> stored_hash then
      raise exception 'invalid_password';
    end if;
  end if;

  select display_name, avatar, piece_skin_index, pet_index into profile
  from so7_user_profiles where user_id = auth.uid();

  insert into so7_game_seats (game_id, user_id, display_name, avatar, piece_skin_index, pet_index)
  values (p_game_id, auth.uid(), profile.display_name, profile.avatar, coalesce(profile.piece_skin_index, 0), profile.pet_index);
end;
$$;
revoke execute on function so7_join_room(text, text) from public;
grant execute on function so7_join_room(text, text) to authenticated;

-- ==========================================================================
-- 【続き1073・2026-12-12】マイページの「総プレイ時間」。
-- ユーザー要望「マイページに『総プレイ時間』の項目入れませんか？ なおその場合
-- 画面を放置している時間は除きます」＋判断「アカウントに貯める／放置は3分」。
--
-- ⚠ 数えるのは**クライアント**（画面が前面にある＋直近3分以内に操作がある時だけ秒を足す）。
--   サーバーは「足された秒を受け取って積む」だけ——last_seen_at の差分で数えると、
--   開きっぱなしの放置が全部プレイ時間になってしまう（要望と逆）。
-- ⚠ 1回に積める上限を 900秒（15分）にしてある。送るのは2分おきなので十分な余裕があり、
--   数え間違い・いたずらで一気に増えるのを止められる。
-- ⚠ 列が無い間もアプリは壊れない（クライアントは専用の小さなクエリで読み、
--   取れなければ行ごと出さない＝所持セヴルと同じ作り）。
-- ==========================================================================
alter table so7_user_profiles add column if not exists play_seconds bigint not null default 0;

create or replace function so7_add_play_seconds(p_seconds integer)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is null then return; end if;
  if p_seconds is null or p_seconds <= 0 then return; end if;
  update so7_user_profiles
     set play_seconds = coalesce(play_seconds, 0) + least(p_seconds, 900)
   where user_id = auth.uid();
end;
$$;
revoke execute on function so7_add_play_seconds(integer) from public;
grant execute on function so7_add_play_seconds(integer) to authenticated;

-- ==========================================================================
-- 【続き1074・2026-12-12】アカウントの削除。
-- プライバシーポリシーを公開するにあたって用意した（「削除のご依頼は下記まで」と
-- 書いて人の手で消すより、本人が押せるボタンの方が速く・確実で・誠実なので）。
--
-- 🔴 **引数で user_id を受け取らない。** 消すのは常に auth.uid() の本人だけ。
--   （security definer は強い権限で走るので、他人のIDを渡せる形にしてはいけない）
-- ⚠ 繋がりは既に正しく張られている（調べた結果）:
--   - so7_user_profiles / so7_user_currency / so7_user_cards / so7_user_unlocks /
--     so7_ranked_players / so7_ranked_queue / so7_friendships / so7_push_subscriptions /
--     so7_game_seats / so7_game_stack_offers は **on delete cascade** ＝一緒に消える
--   - so7_bug_reports / so7_visit_log / so7_match_health は **on delete set null**
--     ＝行は残って user_id が外れる。これはプライバシーポリシーの
--     「不具合の報告に含まれる内容は、削除後も一定期間保存することがあります」と一致する
--     （不具合を直すために必要で、かつ誰の報告かは分からなくなる）。
-- 🔴 戦績管理システムの players の行は **消さずに名前を外す**。
--   消すと他のプレイヤーの対戦履歴まで壊れるため（相手の記録は相手のもの）。
--   名前は重複しても困らないよう、行のidから作った短い接尾辞を付ける
--   （players.name に一意制約があっても失敗しないように）。
-- ⚠ players への更新と storage の掃除は例外を飲む。あちらの作りが変わっていても
--   **アカウントの削除そのものは成立させる**（本人の権利の方が重い）。
-- ⚠ アイコン画像の本体は、押した側（クライアント）が Storage の API で消す。
--   ここで storage.objects の行を消すのは、それが失敗した時の保険。
-- ⚠ 消した後もアクセストークンは期限まで有効なので、クライアントは直後に必ず
--   サインアウトする（src/account-delete.js）。
-- ==========================================================================
create or replace function so7_delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not_signed_in';
  end if;

  -- ① アイコンの画像（avatars バケットの {user_id}.webp。上書き保存なので1枚だけ）
  begin
    delete from storage.objects
     where bucket_id = 'avatars' and name = uid::text || '.webp';
  exception when others then null;
  end;

  -- ② 戦績管理システムの行は、消さずに名前を外す
  begin
    update players
       set user_id = null,
           name = '退会したプレイヤー#' || left(replace(id::text, '-', ''), 6),
           avatar_url = null
     where user_id = uid;
  exception when others then null;
  end;

  -- ③ 本体。これで so7_* の個人データは cascade で一緒に消える
  delete from auth.users where id = uid;
end;
$$;
revoke execute on function so7_delete_my_account() from public;
grant execute on function so7_delete_my_account() to authenticated;

-- ============================================================================
-- 【続き1096・2026-12-16】フレンドを対戦に誘う ＋ フレンドごとのミュート
--
-- ユーザー要望「誘う場合、誘われた側はどうなる？」→「③（プッシュ通知）もいれて、
-- フレンド毎にミュートとかできたらいいんじゃないかな？ LINEとかと同じ仕組みにするのは
-- どう？ ミュートにしてるのは相手にバレないようにするとか！ 心理的な配慮をいれるかんじで！」
--
-- 決めたこと（LINE の「通知オフ」に合わせる）:
--   ・誘いは**行として必ず届く**。ミュートは「**知らせ方を黙らせる**」だけで、
--     自分からフレンド一覧を開けば静かに見える（＝断る自由も、気づかないふりも残る）。
--   ・ミュートしていることは**相手に一切分からない**。誘った側には「送りました」としか
--     出さない（届いたか・既読か・ミュートかは返さない）。断ったことも伝えない
--     （フレンド申請の declined を相手に見せない既存の作法と揃える）。
--
-- 🔴🔴 **ミュートは別テーブルにする（so7_friendships に列を足さない）。**
--   so7_friendships の RLS は「**自分が当事者の行は読める**」＝**相手も読める**ので、
--   あそこに muted 列を置くと**相手の端末から素で読めてしまう**（＝バレる）。
--   so7_friend_mutes は「自分の行だけ」の RLS にして、相手からは1行も見えないようにする。
--
-- ⚠ 招待のテーブルは **RLS を有効にしたまま policy を1つも置かない**＝直接は誰も読めない。
--   読み書きは下の SECURITY DEFINER 関数だけを通す（自分宛の分しか返さない）。
--   これが無いと、誘われた側が status を 'declined' にしたことを誘った側が読めてしまう。
-- ============================================================================

-- ── ミュート（自分 → 相手。自分にしか見えない） ──────────────────────────────
create table if not exists so7_friend_mutes (
  user_id uuid not null references auth.users(id) on delete cascade,
  target_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, target_id)
);
alter table so7_friend_mutes enable row level security;
-- 🔴 自分の行だけ。相手（target_id の側）には select も通らない＝ミュートは漏れない。
drop policy if exists "so7_friend_mutes_own" on so7_friend_mutes;
create policy "so7_friend_mutes_own" on so7_friend_mutes for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── 対戦のお誘い ────────────────────────────────────────────────────────────
create table if not exists so7_friend_invites (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  game_id text not null,
  status text not null default 'pending', -- pending / accepted / declined
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
create index if not exists so7_friend_invites_to_idx on so7_friend_invites (to_user, status, created_at desc);
create index if not exists so7_friend_invites_game_idx on so7_friend_invites (game_id, to_user);
alter table so7_friend_invites enable row level security;
-- 🔴 policy を置かない（＝直接は誰も読めない・書けない）。下の関数だけが触る。
--    ⚠ 再実行で前の版の policy が残らないよう、念のため落としておく。
drop policy if exists "so7_friend_invites_select" on so7_friend_invites;

-- 「この誘いはまだ生きているか」の決め。誘いは**生もの**なので、古いものを有効のままに
-- しておくと「もう誰もいない部屋」へ飛ばしてしまう。10分で切れる。
-- ⚠ 時間はここ1か所だけに書く（クライアント側では数えない）。

-- フレンドを今いる部屋へ誘う。
--   戻り値: 'ok' / 'not_friend'（フレンドが成立していない） / 'no_room'（自分がその部屋に
--           居ない） / 'invalid'。
--   🔴 **ミュートされていても 'ok' を返し、行も作る。** ここで 'muted' を返すと、
--      誘った側の画面から相手の設定が読めてしまう（＝バレる）。黙らせるのは
--      「知らせ方」だけ（プッシュは so7-send-push 側で、画面の札は so7_get_my_invites の
--      muted 印でクライアントが抑える）。
create or replace function so7_invite_friend(p_to uuid, p_game_id text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  ok_friend boolean;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if p_to is null or p_to = me or p_game_id is null or p_game_id = '' then return 'invalid'; end if;

  select exists (
    select 1 from so7_friendships
     where user_a = least(me, p_to) and user_b = greatest(me, p_to) and status = 'accepted'
  ) into ok_friend;
  if not ok_friend then return 'not_friend'; end if;

  -- 誘う人自身がその部屋に居ること（部屋のidを知っているだけでは誘えない＝濫用防止）。
  if not exists (
    select 1 from so7_game_seats s join so7_games g on g.id = s.game_id
     where s.game_id = p_game_id and s.user_id = me and g.status = 'open'
  ) then
    return 'no_room';
  end if;

  -- 溜まった古い誘いはここで掃除する（読む側で消すと、読むだけの関数が書くことになる）。
  delete from so7_friend_invites where created_at < now() - interval '2 days';

  -- 同じ相手を同じ部屋へ何度も誘っても行は増やさない（連打しても1つ）。
  if exists (
    select 1 from so7_friend_invites
     where from_user = me and to_user = p_to and game_id = p_game_id
       and status = 'pending' and created_at > now() - interval '10 minutes'
  ) then
    return 'ok';
  end if;

  insert into so7_friend_invites (from_user, to_user, game_id) values (me, p_to, p_game_id);
  return 'ok';
end;
$$;
revoke execute on function so7_invite_friend(uuid, text) from public;
grant execute on function so7_invite_friend(uuid, text) to authenticated;

-- 自分宛に届いている、まだ生きている誘い。相手の表示名・アバターつき
-- （so7_user_profiles は自分の行しか読めないので、so7_get_friends と同じ理由でここで解禁する）。
--   ⚠ 返すのは**自分宛の分だけ**。自分が出した誘いの行き先や返事は誰にも返さない。
--   ⚠ muted は「**自分が**その相手を黙らせているか」＝自分の設定なので漏れない。
--      これが true の時、クライアントは画面の札を出さない（一覧には静かに出す）。
--   ⚠ 部屋が閉じた・満席になった誘いは返さない（押しても入れないものを見せない）。
create or replace function so7_get_my_invites()
returns table (
  invite_id uuid,
  from_user uuid,
  display_name text,
  avatar text,
  game_id text,
  created_at timestamptz,
  muted boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  return query
    select
      i.id,
      i.from_user,
      p.display_name,
      p.avatar,
      i.game_id,
      i.created_at,
      exists (select 1 from so7_friend_mutes m where m.user_id = me and m.target_id = i.from_user) as muted
    from so7_friend_invites i
    join so7_games g on g.id = i.game_id and g.status = 'open'
    left join so7_user_profiles p on p.user_id = i.from_user
    where i.to_user = me
      and i.status = 'pending'
      and i.created_at > now() - interval '10 minutes'
      and (select count(*) from so7_game_seats s where s.game_id = i.game_id) < 4
    order by i.created_at desc;
end;
$$;
revoke execute on function so7_get_my_invites() from public;
grant execute on function so7_get_my_invites() to authenticated;

-- 誘いに返事をする。'accepted' にしておくと so7_join_room が合言葉を飛ばす（下記）。
--   ⚠ 断ったことは**誘った側に一切返らない**（そもそも向こうは自分の誘いの行を読めない）。
create or replace function so7_respond_invite(p_id uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  row_to uuid;
  row_status text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  select to_user, status into row_to, row_status from so7_friend_invites where id = p_id;
  if row_to is null then return 'none'; end if;
  if row_to <> me then return 'none'; end if; -- 自分宛でなければ、在ることすら知らせない
  if row_status <> 'pending' then return row_status; end if;
  update so7_friend_invites
     set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where id = p_id;
  return case when p_accept then 'accepted' else 'declined' end;
end;
$$;
revoke execute on function so7_respond_invite(uuid, boolean) from public;
grant execute on function so7_respond_invite(uuid, boolean) to authenticated;

-- フレンドごとのミュートを入れる／外す。
create or replace function so7_set_friend_mute(p_target uuid, p_muted boolean)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if p_target is null or p_target = me then return false; end if;
  if p_muted then
    insert into so7_friend_mutes (user_id, target_id) values (me, p_target)
      on conflict (user_id, target_id) do nothing;
  else
    delete from so7_friend_mutes where user_id = me and target_id = p_target;
  end if;
  return true;
end;
$$;
revoke execute on function so7_set_friend_mute(uuid, boolean) from public;
grant execute on function so7_set_friend_mute(uuid, boolean) to authenticated;

-- 自分が黙らせている相手の一覧（フレンド一覧の表示に使う）。
--   ⚠ so7_get_friends は1バイトも変えない（列を足すと戻り値の型が変わり、前の定義の方にも
--      drop を足して回る羽目になる＝続き604 の実害。別の小さな関数で足す方が安い）。
create or replace function so7_get_my_mutes()
returns setof uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  return query select target_id from so7_friend_mutes where user_id = me;
end;
$$;
revoke execute on function so7_get_my_mutes() from public;
grant execute on function so7_get_my_mutes() to authenticated;

-- 🔴 so7_join_room の**置き換え**（引数も戻り値も変えていない＝上書きできる。続き1016 と同じ作法）。
--   足したのは1つだけ: **自分宛に生きている誘いがその部屋にあれば、合言葉の照合を飛ばす。**
--   これが無いと、誘われた側は合言葉を知らないので入れない（フレンドを誘う部屋は、
--   通りすがりが入ってこないようクライアントが自動で合言葉を付けて作る）。
--   ⚠ ランクの部屋の守り（続き1016）はそのまま。誘いで入れるのは合言葉だけ。
create or replace function so7_join_room(p_game_id text, p_password_attempt text default null)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  stored_hash text;
  profile record;
  invited boolean;
begin
  if exists (select 1 from so7_game_seats where game_id = p_game_id and user_id = auth.uid()) then
    return;
  end if;

  if exists (
    select 1 from so7_games g
    where g.id = p_game_id and g.is_ranked
      and not exists (select 1 from so7_game_passwords gp where gp.game_id = g.id)
  ) then
    raise exception 'ranked_match_room';
  end if;

  -- 【続き1096】自分宛の誘い（まだ生きているもの）があるか。
  select exists (
    select 1 from so7_friend_invites i
     where i.game_id = p_game_id and i.to_user = auth.uid()
       and i.status in ('pending', 'accepted')
       and i.created_at > now() - interval '10 minutes'
  ) into invited;

  if not invited then
    select password_hash into stored_hash from so7_game_passwords where game_id = p_game_id;
    if stored_hash is not null then
      if p_password_attempt is null or crypt(p_password_attempt, stored_hash) <> stored_hash then
        raise exception 'invalid_password';
      end if;
    end if;
  end if;

  select display_name, avatar, piece_skin_index, pet_index into profile
  from so7_user_profiles where user_id = auth.uid();

  insert into so7_game_seats (game_id, user_id, display_name, avatar, piece_skin_index, pet_index)
  values (p_game_id, auth.uid(), profile.display_name, profile.avatar, coalesce(profile.piece_skin_index, 0), profile.pet_index);
end;
$$;
revoke execute on function so7_join_room(text, text) from public;
grant execute on function so7_join_room(text, text) to authenticated;

-- ============================================================================
-- 追加(2026-12-20・続き1120): フレンドの「セヴンを始めた日」を返す
--
-- ユーザー要望「フレンドにセブン登録記念日を告知するようにしたい。
--   もうすぐで◯◯さんがセブンをやり始めた記念日です。的な！
--   あともうすぐであなたとフレンドになって◯ヶ月ですとか！」
--
-- 「フレンドになった日」は so7_get_friends() が **もともと created_at で返していた**
-- ので、こちらは何も要らなかった。足りなかったのは**相手がセヴンを始めた日**の方。
-- 🔴 so7_user_profiles には created_at が無い（updated_at だけ）ので、
--    auth.users.created_at を使う。security definer なのでここからは読める。
--
-- ⚠ **戻り値に列を1つ足すので、create or replace では置き換えられない**
--   （Postgres は「返す型が違う」と言って断る）。先に drop する。
--   古い画面は増えた列を**黙って無視する**だけなので、順番はどちらでもよい。
--
-- 実行方法: この file 全体をSQL Editorに貼って実行して構わない（何度実行しても安全）。
--   ⚠ この節だけ貼る場合は、下の drop から grant までをまとめて実行すること。
-- ============================================================================
drop function if exists so7_get_friends();
create or replace function so7_get_friends()
returns table (
  friend_id uuid,
  status text,
  direction text,
  display_name text,
  avatar text,
  last_seen_at timestamptz,
  created_at timestamptz,
  joined_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  return query
    select
      case when f.user_a = me then f.user_b else f.user_a end as friend_id,
      f.status,
      case
        when f.status = 'accepted' then 'mutual'
        when f.requested_by = me then 'outgoing'
        else 'incoming'
      end as direction,
      p.display_name,
      p.avatar,
      p.last_seen_at,
      f.created_at,
      -- 🔴 相手がセヴンを始めた日。記念日を出すためだけに返す（時刻は使わない）。
      --   ⚠ 明示的にキャストする（2026-09-05 の教訓＝returns table は型が厳密）。
      u.created_at::timestamptz as joined_at
    from so7_friendships f
    left join so7_user_profiles p
      on p.user_id = (case when f.user_a = me then f.user_b else f.user_a end)
    left join auth.users u
      on u.id = (case when f.user_a = me then f.user_b else f.user_a end)
    where (f.user_a = me or f.user_b = me)
      -- 断られた申請は自分の画面から静かに消す（相手にも自分にも見せない）。
      and f.status <> 'declined'
    order by f.status, f.created_at desc;
end;
$$;
revoke execute on function so7_get_friends() from public;
grant execute on function so7_get_friends() to authenticated;

-- ============================================================================
-- 追加(2026-12-20・続き1121): フレンドへの贈り物（ギフト価格＝2割引き）
--
-- ユーザー要望「ショップにギフト価格を追加したい！フレンドに贈る場合は半額になるとか！」
--   → ユーザー判断「**二割引きにする**」「**歯止めはなし**」「**送れるのは全て**」。
--
-- 🔴 **値段も相手も、クライアントを信じない。**
--   ・値段は so7_shop_prices（サーバーの表）から引き、2割引きもここで計算する。
--     ⚠ 割合は src/gift-price.js と**同じ**でなければならない（画面に出す値段とズレる）。
--       tools/check-gift-price.mjs が両方を突き合わせる。
--   ・相手は「**成立したフレンド**」だけ（申請中・ブロック中には贈れない）。
--   ・**自分には贈れない**（2割引きで自分に買う抜け道になる）。
-- ⚠ **歯止めは無い**（1人に何度でも、贈り合いも可）＝ユーザー判断。
--   贈り合えば実質2割引きになるが、それを承知の上での決定。
-- ============================================================================

-- 贈った記録。受け取った人に知らせるためだけに在る（残高・所持の正本ではない）。
-- ⚠ クライアントはこの表を直接読まない＝ポリシーを1つも作らない
--   （RLS有効＋ポリシー無し＝SECURITY DEFINER の関数からしか見えない）。
create table if not exists so7_item_gifts (
  id bigint generated always as identity primary key,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('item', 'pack')),
  item_key text,
  qty int not null default 1 check (qty > 0),
  cost int not null check (cost >= 0),
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
alter table so7_item_gifts enable row level security;
create index if not exists so7_item_gifts_to_idx on so7_item_gifts (to_user, seen_at);

-- 2割引きの計算。**1か所だけ**に置く（ギフトの関数が2つあるので、片方だけ直す事故を防ぐ）。
-- 🔴 ceil（切り上げ）。切り捨てだと 1 セヴルぶん店が損をする方へ丸まる。
--    ⚠ src/gift-price.js の ギフト価格() と同じ式。
create or replace function so7_gift_cost(p_full int)
returns int
language sql
immutable
as $$ select ceil(p_full * 0.8)::int $$;

-- 「成立したフレンドか」。**2つのギフト関数が同じ判定を使う**ための1か所
-- （続き1112 の教訓＝同じ条件を2か所に書くと、片方だけ直して再発する）。
-- ⚠ クライアントからは呼ばせない（誰と誰が友達かを問い合わせる口にしない）。
create or replace function so7_are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1 from so7_friendships
    where status = 'accepted'
      and ((user_a = p_a and user_b = p_b) or (user_a = p_b and user_b = p_a))
  );
$$;
revoke execute on function so7_are_friends(uuid, uuid) from public, anon, authenticated;

-- ショップの品を贈る。贈る人の残高から2割引きの額を引き、**相手**の所持品に足す。
drop function if exists so7_gift_item(text, uuid);
create or replace function so7_gift_item(p_item_key text, p_to uuid)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_full int;
  v_cost int;
  v_balance int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_to is null or p_to = v_uid then
    raise exception 'cannot_gift_self';
  end if;
  if not so7_are_friends(v_uid, p_to) then
    raise exception 'not_friends';
  end if;
  select cost into v_full from so7_shop_prices where item_key = p_item_key;
  if v_full is null or v_full <= 0 then
    raise exception 'unknown_item'; -- 値段を知らない物は贈れない（売っていないので）
  end if;
  if exists (select 1 from so7_user_unlocks where user_id = p_to and item_key = p_item_key) then
    raise exception 'already_owned'; -- 相手が持っている物を贈っても無駄になる
  end if;
  v_cost := so7_gift_cost(v_full);
  select balance into v_balance from so7_user_currency where user_id = v_uid for update;
  if coalesce(v_balance, 0) < v_cost then
    raise exception 'insufficient_balance';
  end if;

  insert into so7_user_currency (user_id, balance, updated_at)
  values (v_uid, -v_cost, now())
  on conflict (user_id) do update
    set balance = so7_user_currency.balance - v_cost, updated_at = now();
  insert into so7_user_unlocks (user_id, item_key) values (p_to, p_item_key);
  insert into so7_item_gifts (from_user, to_user, kind, item_key, qty, cost)
  values (v_uid, p_to, 'item', p_item_key, 1, v_cost);
  return v_cost;
end;
$$;
revoke execute on function so7_gift_item(text, uuid) from public, anon;
grant execute on function so7_gift_item(text, uuid) to authenticated;

-- パックを贈る。⚠ 1パックの値段は so7_buy_pack と同じ 100（そちらも定数で持っている）。
--   tools/check-card-packs.mjs が src/card-packs.js の PACK_COST と突き合わせている。
drop function if exists so7_gift_packs(uuid, int);
create or replace function so7_gift_packs(p_to uuid, p_count int default 1)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  c_cost constant int := 100;
  v_n int := greatest(1, least(coalesce(p_count, 1), 10));
  v_cost int;
  v_balance int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_to is null or p_to = v_uid then
    raise exception 'cannot_gift_self';
  end if;
  if not so7_are_friends(v_uid, p_to) then
    raise exception 'not_friends';
  end if;
  v_cost := so7_gift_cost(c_cost) * v_n;
  select balance into v_balance from so7_user_currency where user_id = v_uid for update;
  if coalesce(v_balance, 0) < v_cost then
    raise exception 'insufficient_balance';
  end if;

  update so7_user_currency
    set balance = balance - v_cost, updated_at = now()
    where user_id = v_uid;
  -- ⚠ 相手にはまだ通貨の行が無いことがある（一度も遊んでいない人）ので upsert。
  insert into so7_user_currency (user_id, balance, packs, updated_at)
  values (p_to, 0, v_n, now())
  on conflict (user_id) do update
    set packs = so7_user_currency.packs + v_n, updated_at = now();
  insert into so7_item_gifts (from_user, to_user, kind, item_key, qty, cost)
  values (v_uid, p_to, 'pack', null, v_n, v_cost);
  return v_cost;
end;
$$;
revoke execute on function so7_gift_packs(uuid, int) from public, anon;
grant execute on function so7_gift_packs(uuid, int) to authenticated;

-- 受け取った贈り物のうち、まだ知らせていないもの。
drop function if exists so7_get_my_gifts();
create or replace function so7_get_my_gifts()
returns table (
  id bigint,
  from_name text,
  from_avatar text,
  kind text,
  item_key text,
  qty int,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  return query
    select g.id, p.display_name, p.avatar, g.kind, g.item_key, g.qty, g.created_at
    from so7_item_gifts g
    left join so7_user_profiles p on p.user_id = g.from_user
    where g.to_user = v_uid and g.seen_at is null
    order by g.created_at;
end;
$$;
revoke execute on function so7_get_my_gifts() from public, anon;
grant execute on function so7_get_my_gifts() to authenticated;

-- 知らせ終わった印。⚠ **自分宛てのものしか触れない**（where に to_user を入れてある）。
drop function if exists so7_mark_gifts_seen(bigint[]);
create or replace function so7_mark_gifts_seen(p_ids bigint[])
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  update so7_item_gifts set seen_at = now()
    where to_user = v_uid and seen_at is null and id = any(p_ids);
end;
$$;
revoke execute on function so7_mark_gifts_seen(bigint[]) from public, anon;
grant execute on function so7_mark_gifts_seen(bigint[]) to authenticated;

-- 「この品を、もう持っているフレンド」の一覧（続き1121）。
-- 贈る相手を選ぶ画面で、持っている人には**押せない形**で出すために使う
--   ——押せるのに必ず失敗するボタンを作らない（#729 の家族）。
-- 🔴 **フレンドの分しか返さない**（誰が何を持っているかを広く引ける口にしない）。
--   so7_are_friends() を通すので、申請中・他人の所持は1件も出ない。
drop function if exists so7_friends_owning(text);
create or replace function so7_friends_owning(p_item_key text)
returns setof uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  return query
    select u.user_id
    from so7_user_unlocks u
    where u.item_key = p_item_key
      and u.user_id <> v_uid
      and so7_are_friends(v_uid, u.user_id);
end;
$$;
revoke execute on function so7_friends_owning(text) from public, anon;
grant execute on function so7_friends_owning(text) to authenticated;

-- ============================================================================
-- 【続き1226・2026-12-28】管理者が送った不具合報告では、メールの知らせを出さない（ユーザー要望）。
--   メールは、ダッシュボードで作った Webhook（＝表に付いたトリガー）が Google Apps Script を呼んで出している。
--   そのトリガーに「送った人が管理者でない時だけ」の条件を足す。報告そのものは今までどおり残る。
--   ⚠ ログインせずに送った報告（user_id が空）は、誰か分からないので今までどおり届く。
--   ⚠ Webhook をダッシュボードで作り直したら、条件は消えるので、もう一度ここを実行する。
--   何度実行しても安全（条件が付いている物は飛ばす。失敗したら元のまま）。
-- ============================================================================
do $$
declare
  r record;
  v_admins uuid[];
begin
  select array_agg(id) into v_admins from auth.users
    where email in ('asobuzz.asobazunihairarenai@gmail.com', 'shogoshogo0929@gmail.com');
  if v_admins is null then
    raise notice '管理者のアカウントが見つからないので、何もしていません';
    return;
  end if;
  for r in
    select g.tgname, pg_get_triggerdef(g.oid) as def
    from pg_trigger g
    where g.tgrelid = 'public.so7_bug_reports'::regclass
      and not g.tgisinternal
      and g.tgqual is null
      and pg_get_triggerdef(g.oid) ilike '%supabase_functions.http_request%'
  loop
    begin
      execute format('drop trigger %I on public.so7_bug_reports', r.tgname);
      execute regexp_replace(
        r.def,
        ' EXECUTE (FUNCTION|PROCEDURE) ',
        format(' WHEN (NEW.user_id IS NULL OR NEW.user_id <> ALL (%L::uuid[])) EXECUTE \1 ', v_admins)
      );
      raise notice 'メールの知らせに、管理者を除く条件を付けました: %', r.tgname;
    exception when others then
      raise notice '条件を付けられなかったので、元のままです: % / %', r.tgname, sqlerrm;
    end;
  end loop;
end $$;

-- ============================================================================
-- 【続き1233】駒装飾（王冠・翼など、駒に付ける飾り）
--   so7_user_profiles.piece_deco … その人が付けている物の名前（''＝なし、null＝まだ選んでいない）
--   so7_game_seats.piece_deco    … その対局の席。相手の画面にも出すため
-- 席の行を作る関数は3つあるので、関数は触らず、行ができる時にプロフィールから写す。
-- 何度流しても同じ。
-- ============================================================================
alter table public.so7_user_profiles add column if not exists piece_deco text;
alter table public.so7_game_seats add column if not exists piece_deco text;

create or replace function public.so7_copy_piece_deco()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.piece_deco is null then
    select p.piece_deco into new.piece_deco from so7_user_profiles p where p.user_id = new.user_id;
  end if;
  return new;
end;
$$;
revoke all on function public.so7_copy_piece_deco() from public, anon, authenticated;

drop trigger if exists so7_seat_piece_deco on public.so7_game_seats;
create trigger so7_seat_piece_deco before insert on public.so7_game_seats
  for each row execute function public.so7_copy_piece_deco();

-- ============================================================================
-- 【続き1241】駒の軌跡（駒が動いた跡に残る絵）。作りは続き1233 の駒装飾と同じ。何度流しても同じ。
-- ============================================================================
alter table public.so7_user_profiles add column if not exists piece_trail text;
alter table public.so7_game_seats add column if not exists piece_trail text;

create or replace function public.so7_copy_piece_trail()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.piece_trail is null then
    select p.piece_trail into new.piece_trail from so7_user_profiles p where p.user_id = new.user_id;
  end if;
  return new;
end;
$$;
revoke all on function public.so7_copy_piece_trail() from public, anon, authenticated;

drop trigger if exists so7_seat_piece_trail on public.so7_game_seats;
create trigger so7_seat_piece_trail before insert on public.so7_game_seats
  for each row execute function public.so7_copy_piece_trail();
