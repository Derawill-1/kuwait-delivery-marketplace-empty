-- Centrally managed, bilingual Rider training content.
create table if not exists public.rider_help_articles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  category text not null check (category in (
    'onboarding','accepting_tasks','pickup_delivery',
    'bulk_deliveries','history_active_task','support'
  )),
  title_en text not null,
  title_ar text not null,
  body_en text not null,
  body_ar text not null,
  sort_order integer not null default 100,
  is_published boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rider_help_article_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint rider_help_article_title_length check (
    length(trim(title_en)) between 1 and 120 and length(trim(title_ar)) between 1 and 120
  ),
  constraint rider_help_article_body_length check (
    length(trim(body_en)) between 1 and 6000 and length(trim(body_ar)) between 1 and 6000
  ),
  constraint rider_help_article_sort_order check (sort_order between 0 and 10000)
);

alter table public.rider_help_articles enable row level security;
revoke all on table public.rider_help_articles from anon, authenticated;
grant all on table public.rider_help_articles to service_role;

create or replace function public.rider_list_help_articles()
returns table(
  id uuid, slug text, category text, title_en text, title_ar text,
  body_en text, body_ar text, sort_order integer, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  return query
    select a.id,a.slug,a.category,a.title_en,a.title_ar,a.body_en,a.body_ar,a.sort_order,a.updated_at
    from public.rider_help_articles a
    where a.is_published
    order by a.sort_order,a.created_at,a.id;
end;
$$;

create or replace function public.rabta_admin_list_rider_help_articles()
returns table(
  id uuid, slug text, category text, title_en text, title_ar text,
  body_en text, body_ar text, sort_order integer, is_published boolean, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (
    public.rabta_admin_has_permission('support.view')
    or public.rabta_admin_has_permission('support.manage')
    or public.rabta_admin_has_permission('settings.view')
  ) then
    raise exception 'Not authorized to view Rider help content';
  end if;
  return query
    select a.id,a.slug,a.category,a.title_en,a.title_ar,a.body_en,a.body_ar,
           a.sort_order,a.is_published,a.updated_at
    from public.rider_help_articles a
    order by a.sort_order,a.created_at,a.id;
end;
$$;

create or replace function public.rabta_admin_upsert_rider_help_article(
  p_id uuid,
  p_slug text,
  p_category text,
  p_title_en text,
  p_title_ar text,
  p_body_en text,
  p_body_ar text,
  p_sort_order integer,
  p_is_published boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_before jsonb;
begin
  if auth.uid() is null or not (
    public.rabta_admin_has_permission('support.manage')
    or public.rabta_admin_has_permission('settings.manage')
  ) then
    raise exception 'Not authorized to manage Rider help content';
  end if;

  if nullif(trim(coalesce(p_slug,'')),'') is null
     or trim(p_slug) !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Use a lowercase URL-safe article slug.';
  end if;
  if p_category not in ('onboarding','accepting_tasks','pickup_delivery','bulk_deliveries','history_active_task','support') then
    raise exception 'Invalid Rider help category.';
  end if;
  if length(trim(coalesce(p_title_en,''))) not between 1 and 120
     or length(trim(coalesce(p_title_ar,''))) not between 1 and 120 then
    raise exception 'English and Arabic titles are required (maximum 120 characters).';
  end if;
  if length(trim(coalesce(p_body_en,''))) not between 1 and 6000
     or length(trim(coalesce(p_body_ar,''))) not between 1 and 6000 then
    raise exception 'English and Arabic guide content is required (maximum 6000 characters).';
  end if;
  if p_sort_order is null or p_sort_order not between 0 and 10000 then
    raise exception 'Sort order must be between 0 and 10000.';
  end if;

  if p_id is null then
    insert into public.rider_help_articles(
      slug,category,title_en,title_ar,body_en,body_ar,sort_order,is_published,created_by,updated_by
    ) values (
      trim(p_slug),p_category,trim(p_title_en),trim(p_title_ar),trim(p_body_en),trim(p_body_ar),
      p_sort_order,coalesce(p_is_published,false),auth.uid(),auth.uid()
    ) returning id into v_id;
    v_before := null;
  else
    select jsonb_build_object(
      'slug',slug,'category',category,'title_en',title_en,'title_ar',title_ar,
      'body_en',body_en,'body_ar',body_ar,'sort_order',sort_order,'is_published',is_published
    ) into v_before
    from public.rider_help_articles where id=p_id for update;
    if not found then raise exception 'Rider help article not found.'; end if;

    update public.rider_help_articles
    set slug=trim(p_slug),category=p_category,title_en=trim(p_title_en),title_ar=trim(p_title_ar),
        body_en=trim(p_body_en),body_ar=trim(p_body_ar),sort_order=p_sort_order,
        is_published=coalesce(p_is_published,false),updated_by=auth.uid(),updated_at=now()
    where id=p_id
    returning id into v_id;
  end if;

  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
  values(
    auth.uid(),
    case when p_id is null then 'rider_help_article.created' else 'rider_help_article.updated' end,
    'rider_help_article',
    v_id::text,
    jsonb_build_object(
      'before',v_before,
      'after',jsonb_build_object(
        'slug',trim(p_slug),'category',p_category,'title_en',trim(p_title_en),
        'title_ar',trim(p_title_ar),'sort_order',p_sort_order,
        'is_published',coalesce(p_is_published,false)
      )
    )
  );
  return v_id;
end;
$$;

revoke all on function public.rider_list_help_articles() from public, anon;
revoke all on function public.rabta_admin_list_rider_help_articles() from public, anon;
revoke all on function public.rabta_admin_upsert_rider_help_article(uuid,text,text,text,text,text,text,integer,boolean) from public, anon;
grant execute on function public.rider_list_help_articles() to authenticated, service_role;
grant execute on function public.rabta_admin_list_rider_help_articles() to authenticated, service_role;
grant execute on function public.rabta_admin_upsert_rider_help_article(uuid,text,text,text,text,text,text,integer,boolean) to authenticated, service_role;

insert into public.rider_help_articles(
  slug,category,title_en,title_ar,body_en,body_ar,sort_order,is_published
) values
(
  'account-onboarding','onboarding',
  'Get started and complete onboarding','ابدأ وأكمل التسجيل',
  'Create your Rider account and complete every required profile field. Upload clear images of the front and back of your Civil ID and your profile photo. Submit the documents for review. You may browse available deliveries while your application is being reviewed, but you cannot accept a task until RABTA approves your Rider account. Keep your WhatsApp number and vehicle details accurate.',
  'أنشئ حساب السائق وأكمل جميع بيانات الملف الشخصي المطلوبة. ارفع صوراً واضحة للوجه الأمامي والخلفي للبطاقة المدنية وصورة الملف الشخصي، ثم أرسل المستندات للمراجعة. يمكنك تصفح طلبات التوصيل المتاحة أثناء مراجعة طلبك، لكن لا يمكنك قبول أي مهمة قبل اعتماد حسابك من ربط. تأكد من صحة رقم واتساب وبيانات المركبة.',
  10,true
),
(
  'find-and-accept-tasks','accepting_tasks',
  'Find and accept a delivery','اعثر على طلب توصيل واقبله',
  'Open Jobs to see available deliveries. Review the pickup location, destination, route details and any batch stops before accepting. Accept only when you are ready and able to complete the delivery. You can hold only one active task at a time. Once accepted, follow the task stages in order; do not accept another task until the current one is completed or resolved by RABTA.',
  'افتح قسم الوظائف لعرض طلبات التوصيل المتاحة. راجع موقع الاستلام والوجهة وتفاصيل المسار وجميع محطات الطلبات المجمعة قبل القبول. لا تقبل الطلب إلا عندما تكون مستعداً وقادراً على إكماله. يمكنك الاحتفاظ بمهمة نشطة واحدة فقط في كل مرة. بعد القبول، اتبع مراحل المهمة بالترتيب ولا تقبل مهمة أخرى قبل إكمال الحالية أو معالجتها من قبل ربط.',
  20,true
),
(
  'pickup-and-delivery-stages','pickup_delivery',
  'Pick up and complete a delivery','استلم الطلب وأكمل التوصيل',
  'Travel to the business pickup point and confirm that you have collected the correct package before recording pickup in the app. Follow the in-app route to the customer. Hand the package to the intended recipient, then record the delivery result in the app. For a batch, complete each stop in its displayed sequence. Never mark a delivery complete before the handover has actually happened.',
  'توجه إلى موقع استلام المتجر وتأكد من استلام الطرد الصحيح قبل تسجيل الاستلام في التطبيق. اتبع المسار داخل التطبيق إلى العميل. سلّم الطرد إلى المستلم المقصود ثم سجّل نتيجة التوصيل في التطبيق. في الطلبات المجمعة، أكمل كل محطة حسب الترتيب المعروض. لا تسجل اكتمال التوصيل قبل حدوث التسليم فعلياً.',
  30,true
),
(
  'manage-bulk-deliveries','bulk_deliveries',
  'Manage bulk deliveries','إدارة طلبات التوصيل المجمعة',
  'A bulk task contains multiple delivery stops. Review the full stop list and route order before accepting. Keep the task open and complete each stop in the displayed order. Record the correct outcome for every stop. If a stop cannot be completed, use the available issue or review process and contact support rather than skipping or changing the sequence yourself.',
  'تحتوي المهمة المجمعة على عدة محطات توصيل. راجع قائمة المحطات كاملة وترتيب المسار قبل القبول. أبقِ المهمة مفتوحة وأكمل كل محطة حسب الترتيب المعروض. سجّل النتيجة الصحيحة لكل محطة. إذا تعذر إكمال إحدى المحطات، استخدم إجراء الإبلاغ أو المراجعة المتاح وتواصل مع الدعم بدلاً من تخطي المحطة أو تغيير الترتيب بنفسك.',
  40,true
),
(
  'return-to-active-task','history_active_task',
  'Return to an active task from History','العودة إلى المهمة النشطة من السجل',
  'If you leave the delivery workflow or open another section by mistake, go to History. Your current active task appears as the first highlighted blue card above completed deliveries. Tap that card to return to the same task and its current stage. Completed tasks appear below in green. Do not accept a second task while one is active.',
  'إذا غادرت شاشة تنفيذ التوصيل أو فتحت قسماً آخر بالخطأ، انتقل إلى السجل. ستظهر مهمتك النشطة الحالية في أول بطاقة مميزة باللون الأزرق فوق الطلبات المكتملة. اضغط على البطاقة للعودة إلى المهمة نفسها والمرحلة الحالية. تظهر المهام المكتملة أسفلها باللون الأخضر. لا تقبل مهمة ثانية أثناء وجود مهمة نشطة.',
  50,true
),
(
  'contact-rabta-support','support',
  'Contact RABTA Rider Support','تواصل مع دعم سائقي ربط',
  'For help with onboarding, account approval, a delivery, payment or an app problem, use the WhatsApp or email support options shown in this section. Include your task or order reference and a short description of the issue. If a delivery cannot safely continue, contact support promptly. Never share your password, one-time verification code or private account credentials.',
  'للحصول على المساعدة بشأن التسجيل أو اعتماد الحساب أو التوصيل أو المدفوعات أو مشكلة في التطبيق، استخدم خيارات دعم واتساب أو البريد الإلكتروني المعروضة في هذا القسم. أرفق رقم المهمة أو الطلب واكتب وصفاً مختصراً للمشكلة. إذا تعذر مواصلة التوصيل بأمان، تواصل مع الدعم فوراً. لا تشارك كلمة المرور أو رمز التحقق لمرة واحدة أو بيانات الدخول الخاصة بحسابك.',
  60,true
)
on conflict (slug) do nothing;
