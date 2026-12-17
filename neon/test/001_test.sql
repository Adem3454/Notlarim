-- YALNIZCA boş bir test veritabanında: schema.sql ve 001 sonrasında çalıştırılır. Sonunda her şeyi geri alır.
\set ON_ERROR_STOP on
begin;
do $$
declare g uuid;
begin
  insert into notlarim_groups (user_id, name) values ('u','Matematik') returning id into g;
  -- eski API'nin yaptığı ekleme hâlâ çalışmalı
  insert into notlarim_items (user_id, group_id, title, kind, path, size_bytes) values ('u', g, 'IŞIK İntegral', 'image', 'u/a', 1);
  insert into notlarim_items (user_id, group_id, title, kind, body) values ('u', g, 'Not', 'note', 'Türev çalış');
  assert (select count(*) from notlarim_items where search_text like '%' || notera_fold('ışık integral') || '%') = 1;
  assert (select count(*) from notlarim_items where search_text like '%' || notera_fold('TÜREV') || '%') = 1;
  begin
    insert into notlarim_items (user_id, group_id, title, kind) values ('u', g, 'boş', 'pdf');
    raise exception 'dosyasız pdf kabul edildi';
  exception when check_violation then null;
  end;
end $$;
rollback;
\echo TEST GECTI
