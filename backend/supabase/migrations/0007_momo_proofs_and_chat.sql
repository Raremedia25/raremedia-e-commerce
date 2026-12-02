-- RAREMEDIA E-COMMERCE: pay by MTN MoMo with proof of payment, and customer chat.
-- Run AFTER 0006_visitor_catalogue_access.sql. Run once.
--
-- MoMo here is a MANUAL payment: the customer sends money to the store's MoMo
-- number or MoMo Pay code, then uploads a screenshot (or sends it on WhatsApp).
-- Uploading a proof never marks an order as paid. Only an admin does that,
-- after checking the money really arrived.

-- ---------------------------------------------------------------------------
-- Payment details shown to customers (editable in Admin > Delivery & settings)
-- ---------------------------------------------------------------------------
insert into public.store_settings (setting_key, setting_value, description) values
  ('momo_number', '"0781425110"'::jsonb, 'MTN MoMo number customers send money to'),
  ('momo_name', '"Isaie Uwiragiye"'::jsonb, 'Name registered on the MoMo number'),
  ('momo_pay_code', '"488852"'::jsonb, 'MoMo Pay merchant code'),
  ('momo_pay_name', '"Isaie"'::jsonb, 'Name shown for the MoMo Pay code'),
  ('whatsapp_number', '"250781425110"'::jsonb, 'WhatsApp number in international format, digits only'),
  ('chat_assistant_enabled', 'true'::jsonb, 'Automatic chat replies while no admin is answering')
on conflict (setting_key) do nothing;

update public.store_settings set setting_value = 'true'::jsonb where setting_key = 'mtn_momo_enabled';

create policy "Public can read payment details" on public.store_settings
  for select to anon, authenticated
  using (setting_key in ('momo_number', 'momo_name', 'momo_pay_code', 'momo_pay_name', 'whatsapp_number'));

-- ---------------------------------------------------------------------------
-- Proof of payment
-- ---------------------------------------------------------------------------
create table public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  file_path text not null unique,          -- path inside the private "payment-proofs" bucket
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index payment_proofs_order_idx on public.payment_proofs(order_id);

alter table public.payment_proofs enable row level security;
create policy "Customers and admins read payment proofs" on public.payment_proofs
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_admin())));
revoke all on public.payment_proofs from anon, authenticated;
grant select on public.payment_proofs to authenticated;

-- Screenshots are private: anyone may add one, only admins can open them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-proofs', 'payment-proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Anyone can upload a payment proof" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'payment-proofs');
create policy "Admins view payment proofs" on storage.objects
  for select to authenticated using (bucket_id = 'payment-proofs' and public.is_admin());
create policy "Admins delete payment proofs" on storage.objects
  for delete to authenticated using (bucket_id = 'payment-proofs' and public.is_admin());

-- The order a caller may act on: their own (signed in), or one they can
-- identify with the phone number or email used at checkout (guest).
create or replace function public._order_for_caller(p_order_number text, p_contact text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_contact text := lower(btrim(coalesce(p_contact, '')));
  v_digits text := regexp_replace(coalesce(p_contact, ''), '[^0-9]', '', 'g');
begin
  select * into v_order from public.orders where order_number = upper(btrim(coalesce(p_order_number, '')));
  if not found then return null; end if;
  if auth.uid() is not null and v_order.user_id = auth.uid() then return v_order.id; end if;
  if position('@' in v_contact) > 0 then
    if v_order.customer_email is not null and v_order.customer_email = v_contact then return v_order.id; end if;
  elsif char_length(v_digits) >= 9 and right(v_order.customer_phone_digits, 9) = right(v_digits, 9) then
    return v_order.id;
  end if;
  return null;
end;
$$;

-- Attach an uploaded screenshot to an order and tell staff a payment is waiting to be checked.
create or replace function public.submit_payment_proof(p_order_number text, p_contact text, p_file_path text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid := public._order_for_caller(p_order_number, p_contact);
  v_order public.orders%rowtype;
begin
  if v_order_id is null then
    raise exception using errcode = 'P0001', message = 'order_not_found';
  end if;
  select * into v_order from public.orders where id = v_order_id;
  if v_order.status = 'cancelled' then
    raise exception using errcode = 'P0001', message = 'order_is_cancelled';
  end if;
  if exists (select 1 from public.payments where order_id = v_order_id and status = 'paid') then
    raise exception using errcode = 'P0001', message = 'already_paid';
  end if;
  -- The file must sit in this order's own folder and must really have been uploaded.
  if p_file_path is null
     or p_file_path !~ ('^' || v_order.order_number || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')
     or not exists (select 1 from storage.objects where bucket_id = 'payment-proofs' and name = p_file_path) then
    raise exception using errcode = 'P0001', message = 'invalid_request';
  end if;
  if (select count(*) from public.payment_proofs where order_id = v_order_id) >= 5 then
    raise exception using errcode = 'P0001', message = 'too_many_proofs';
  end if;

  insert into public.payment_proofs (order_id, file_path, note)
  values (v_order_id, p_file_path, nullif(btrim(left(p_note, 300)), ''));

  -- "processing" = proof received, waiting for an admin to check it. Not paid.
  update public.payments set status = 'processing' where order_id = v_order_id and status in ('pending', 'failed');

  return public._order_view(v_order_id, auth.uid() is not null and v_order.user_id = auth.uid());
end;
$$;

revoke all on function public._order_for_caller(text, text) from public, anon, authenticated;
revoke all on function public.submit_payment_proof(text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_payment_proof(text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Chat
-- ---------------------------------------------------------------------------
create table public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  guest_token_hash text unique,            -- guests are recognised by a secret kept in their browser
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 80),
  customer_contact text check (char_length(customer_contact) <= 254),
  locale text not null default 'en' check (locale in ('en', 'rw')),
  status text not null default 'open' check (status in ('open', 'closed')),
  unread_for_admin integer not null default 0,
  last_admin_reply_at timestamptz,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index chat_conversations_user_idx on public.chat_conversations(user_id) where user_id is not null;
create index chat_conversations_recent_idx on public.chat_conversations(last_message_at desc);

create table public.chat_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  sender text not null check (sender in ('customer', 'admin', 'assistant')),
  admin_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index chat_messages_conversation_idx on public.chat_messages(conversation_id, id);

alter table public.chat_conversations enable row level security;
alter table public.chat_messages enable row level security;
create policy "Admins and owners read conversations" on public.chat_conversations
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "Admins and owners read messages" on public.chat_messages
  for select to authenticated using (
    exists (select 1 from public.chat_conversations c where c.id = conversation_id and (c.user_id = auth.uid() or public.is_admin())));
-- All writes go through the functions below.
revoke all on public.chat_conversations, public.chat_messages from anon, authenticated;
grant select on public.chat_conversations, public.chat_messages to authenticated;

-- The caller's conversation: by account when signed in, otherwise by guest secret.
create or replace function public._chat_conversation_id(p_token text)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id from public.chat_conversations c
  where case
    when auth.uid() is not null then c.user_id = auth.uid()
    else char_length(coalesce(p_token, '')) >= 32 and c.guest_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  end
  limit 1;
$$;

-- The automatic assistant. It answers common questions from live store data
-- and never invents anything: when it has no answer it says a person will reply.
create or replace function public._chat_auto_reply(p_conversation_id uuid, p_body text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.chat_conversations%rowtype;
  v_text text := lower(coalesce(p_body, ''));
  v_rw boolean;
  v_number text;
  v_order public.orders%rowtype;
  v_payment text;
  v_fees text;
  v_setting jsonb;
  v_whatsapp text;
  v_fallback text;
begin
  select * into v_conv from public.chat_conversations where id = p_conversation_id;
  v_rw := v_conv.locale = 'rw';
  select coalesce(jsonb_object_agg(setting_key, setting_value), '{}'::jsonb) into v_setting from public.store_settings
  where setting_key in ('momo_number', 'momo_name', 'momo_pay_code', 'whatsapp_number');
  v_whatsapp := '+' || coalesce(v_setting ->> 'whatsapp_number', '');

  -- 1. An order number: report that order's status, but only to its owner.
  v_number := upper(substring(p_body from '(?i)RM-[0-9]{6}-[0-9A-F]{10}'));
  if v_number is not null then
    select * into v_order from public.orders o
    where o.order_number = v_number
      and ((v_conv.user_id is not null and o.user_id = v_conv.user_id)
        or (char_length(regexp_replace(coalesce(v_conv.customer_contact, ''), '[^0-9]', '', 'g')) >= 9
            and right(o.customer_phone_digits, 9) = right(regexp_replace(v_conv.customer_contact, '[^0-9]', '', 'g'), 9))
        or (o.customer_email is not null and o.customer_email = lower(btrim(coalesce(v_conv.customer_contact, '')))));
    if not found then
      return case when v_rw
        then 'Sinabashije guhuza iyo nimero n''amakuru yawe. Koresha urupapuro "Kurikirana ibyo watumije" wandike nimero y''ibyo watumije na telefoni wakoresheje.'
        else 'I could not match that order number to your details. Please use the "Track an order" page with the order number and the phone number you used at checkout.' end;
    end if;
    select p.status::text into v_payment from public.payments p where p.order_id = v_order.id order by p.created_at desc limit 1;
    return case when v_rw
      then format('Ibyo watumije %s: %s. Kwishyura: %s.', v_order.order_number,
        case v_order.status when 'pending' then 'bitegereje kwemezwa' when 'confirmed' then 'byemejwe' when 'processing' then 'birategurwa'
          when 'shipped' then 'byoherejwe' when 'delivered' then 'byagejejwe' else 'byahagaritswe' end,
        case v_payment when 'paid' then 'byishyuwe' when 'processing' then 'turimo kugenzura ubwishyu' else 'ntibirishyurwa' end)
      else format('Order %s is %s. Payment: %s.', v_order.order_number,
        case v_order.status when 'pending' then 'pending confirmation' when 'confirmed' then 'confirmed' when 'processing' then 'being prepared'
          when 'shipped' then 'shipped' when 'delivered' then 'delivered' else 'cancelled' end,
        case v_payment when 'paid' then 'paid' when 'processing' then 'we are checking your payment' else 'not paid yet' end) end;
  end if;

  -- 2. How to pay.
  if v_text ~ '(pay|momo|mobile money|kwishyur|ishyur|nishyur|screenshot|proof|ubwishyu)' then
    return case when v_rw
      then format('Ushobora kwishyura kuri MTN MoMo: ohereza kuri %s (%s) cyangwa ukoreshe MoMo Pay kode %s. Nyuma yo kwishyura, ohereza ifoto y''ubutumwa bw''ubwishyu ku rupapuro rw''ibyo watumije cyangwa kuri WhatsApp %s. Ushobora no kwishyura ubishyikirijwe aho bishoboka.',
        v_setting ->> 'momo_number', v_setting ->> 'momo_name', v_setting ->> 'momo_pay_code', v_whatsapp)
      else format('You can pay with MTN MoMo: send to %s (%s) or use MoMo Pay code %s. After paying, upload the screenshot of the payment message on your order page, or send it on WhatsApp %s. Cash on Delivery is also available where offered.',
        v_setting ->> 'momo_number', v_setting ->> 'momo_name', v_setting ->> 'momo_pay_code', v_whatsapp) end;
  end if;

  -- 3. Delivery and its cost, from the live delivery methods.
  if v_text ~ '(deliver|shipping|kugez|kohereza|transport|\mfees?\M|ikiguzi)' then
    select string_agg(format('%s: %s RWF', case when v_rw then d.name_rw else d.name_en end, to_char(d.fee, 'FM999,999,990')), '; ' order by d.sort_order)
    into v_fees from public.delivery_methods d where d.is_active;
    return case when v_rw then 'Uburyo bwo kugezwaho ibicuruzwa n''ibiciro byabwo: ' || coalesce(v_fees, '-') || '.'
                else 'Delivery options and fees: ' || coalesce(v_fees, '-') || '.' end;
  end if;

  -- 4. Asking about an order without giving its number.
  if v_text ~ '(order|track|status|commande|natumij|watumij|aho bigeze|gutumiza)' then
    return case when v_rw
      then 'Nyoherereza nimero y''ibyo watumije (itangirwa na RM-) nkubwire aho bigeze.'
      else 'Send me your order number (it starts with RM-) and I will tell you its status.' end;
  end if;

  -- 5. Greeting.
  if v_text ~ '^\s*(hi|hello|hey|good morning|good afternoon|good evening|muraho|mwaramutse|mwiriwe|bite|amakuru)\M' then
    return case when v_rw
      then format('Muraho %s! Nakubwira ibijyanye no kwishyura, kugezwaho ibicuruzwa, cyangwa aho ibyo watumije bigeze. Ni iki nagufasha?', v_conv.customer_name)
      else format('Hello %s! I can help with payment, delivery, or the status of an order. What would you like to know?', v_conv.customer_name) end;
  end if;

  -- 6. Anything else is for a person. Say so once, not after every message.
  v_fallback := case when v_rw
    then format('Murakoze. Ubutumwa bwanyu twabugejeje ku bakozi bacu, barabasubiza hano vuba bishoboka. Mushobora no kutwandikira kuri WhatsApp %s.', v_whatsapp)
    else format('Thank you. I have passed your message to our team and someone will reply here as soon as they are free. You can also reach us on WhatsApp %s.', v_whatsapp) end;
  if exists (
    select 1 from public.chat_messages m
    where m.conversation_id = p_conversation_id and m.sender = 'assistant' and m.body = v_fallback
      and m.created_at > now() - interval '30 minutes') then
    return null;
  end if;
  return v_fallback;
end;
$$;

-- Messages after p_after, for the customer's own conversation.
create or replace function public.chat_fetch(p_token text, p_after bigint default 0)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'conversation_id', c.id,
    'status', c.status,
    'customer_name', c.customer_name,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at) order by m.id)
      from public.chat_messages m where m.conversation_id = c.id and m.id > coalesce(p_after, 0)), '[]'::jsonb))
  from public.chat_conversations c
  where c.id = public._chat_conversation_id(p_token);
$$;

-- Start (or return) the caller's conversation.
create or replace function public.chat_open(p_token text, p_name text, p_contact text default null, p_locale text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := public._chat_conversation_id(p_token);
  v_name text := nullif(btrim(left(p_name, 80)), '');
  v_contact text := nullif(btrim(left(p_contact, 254)), '');
  v_locale text := case when p_locale = 'rw' then 'rw' else 'en' end;
begin
  if v_id is null then
    if v_uid is not null then
      v_name := coalesce(v_name, (select nullif(btrim(full_name), '') from public.profiles where id = v_uid), 'Customer');
      v_contact := coalesce(v_contact, (select phone from public.profiles where id = v_uid), (select email from auth.users where id = v_uid));
    elsif char_length(coalesce(p_token, '')) < 32 then
      raise exception using errcode = 'P0001', message = 'invalid_request';
    end if;
    if v_name is null or char_length(v_name) < 2 then
      raise exception using errcode = 'P0001', message = 'customer_name_required';
    end if;
    insert into public.chat_conversations (user_id, guest_token_hash, customer_name, customer_contact, locale)
    values (v_uid, case when v_uid is null then encode(sha256(convert_to(p_token, 'UTF8')), 'hex') end, v_name, v_contact, v_locale)
    returning id into v_id;
    insert into public.chat_messages (conversation_id, sender, body) values (v_id, 'assistant',
      case when v_locale = 'rw'
        then format('Muraho %s! Murakaza neza kuri RAREMEDIA. Andika ikibazo cyawe hano. Niba abakozi bacu bahuze, ndagusubiza ako kanya ku bijyanye no kwishyura, kugezwaho ibicuruzwa n''aho ibyo watumije bigeze.', v_name)
        else format('Hello %s! Welcome to RAREMEDIA. Type your question here. If our team is busy, I will answer straight away about payment, delivery and order status.', v_name) end);
  end if;
  return public.chat_fetch(p_token, 0);
end;
$$;

-- A customer message. The assistant answers when no admin has replied recently.
create or replace function public.chat_send(p_token text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := public._chat_conversation_id(p_token);
  v_body text := nullif(btrim(left(p_body, 2000)), '');
  v_conv public.chat_conversations%rowtype;
  v_reply text;
begin
  if v_id is null then
    raise exception using errcode = 'P0001', message = 'chat_not_started';
  end if;
  if v_body is null then
    raise exception using errcode = 'P0001', message = 'invalid_request';
  end if;
  if (select count(*) from public.chat_messages where conversation_id = v_id and sender = 'customer' and created_at > now() - interval '5 minutes') >= 30 then
    raise exception using errcode = 'P0001', message = 'too_many_messages';
  end if;

  select * into v_conv from public.chat_conversations where id = v_id for update;
  insert into public.chat_messages (conversation_id, sender, body) values (v_id, 'customer', v_body);
  update public.chat_conversations
  set last_message_at = now(), status = 'open', unread_for_admin = unread_for_admin + 1
  where id = v_id;

  if public._setting_enabled('chat_assistant_enabled')
     and (v_conv.last_admin_reply_at is null or v_conv.last_admin_reply_at < now() - interval '5 minutes') then
    v_reply := public._chat_auto_reply(v_id, v_body);
    if v_reply is not null then
      insert into public.chat_messages (conversation_id, sender, body) values (v_id, 'assistant', v_reply);
    end if;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Admin side.
create or replace function public.chat_admin_reply(p_conversation_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_body text := nullif(btrim(left(p_body, 2000)), '');
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'not_authorized';
  end if;
  if v_body is null or not exists (select 1 from public.chat_conversations where id = p_conversation_id) then
    raise exception using errcode = 'P0001', message = 'invalid_request';
  end if;
  insert into public.chat_messages (conversation_id, sender, admin_id, body) values (p_conversation_id, 'admin', auth.uid(), v_body);
  update public.chat_conversations
  set last_message_at = now(), last_admin_reply_at = now(), unread_for_admin = 0, status = 'open'
  where id = p_conversation_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.chat_admin_update(p_conversation_id uuid, p_mark_read boolean default true, p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'not_authorized';
  end if;
  update public.chat_conversations
  set unread_for_admin = case when p_mark_read then 0 else unread_for_admin end,
      status = case when p_status in ('open', 'closed') then p_status else status end
  where id = p_conversation_id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public._chat_conversation_id(text) from public, anon, authenticated;
revoke all on function public._chat_auto_reply(uuid, text) from public, anon, authenticated;
revoke all on function public.chat_fetch(text, bigint) from public, anon, authenticated;
revoke all on function public.chat_open(text, text, text, text) from public, anon, authenticated;
revoke all on function public.chat_send(text, text) from public, anon, authenticated;
revoke all on function public.chat_admin_reply(uuid, text) from public, anon, authenticated;
revoke all on function public.chat_admin_update(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.chat_fetch(text, bigint) to anon, authenticated;
grant execute on function public.chat_open(text, text, text, text) to anon, authenticated;
grant execute on function public.chat_send(text, text) to anon, authenticated;
grant execute on function public.chat_admin_reply(uuid, text) to authenticated;
grant execute on function public.chat_admin_update(uuid, boolean, text) to authenticated;
