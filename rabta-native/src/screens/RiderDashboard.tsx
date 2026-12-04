import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import RabtaMap from '../components/RabtaMap';
import { AccountPreferences, useRabtaPreferences } from '../lib/preferences';
import { RABTA_COLORS } from '../lib/designTokens';

// Show both references: RABTA (RBT-00001) and the vendor's own (PP-00001).
function refLabel(rbt?: string | null, vendorRef?: string | null) {
  return [rbt, vendorRef].filter(Boolean).join(' · ');
}

type Props = {
  canAcceptTasks: boolean;
  onSignOut?: () => void;
};

type Stop = {
  order_id: string;
  order_number: string;
  vendor_order_number?: string | null;
  customer_name: string;
  delivery_address: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  distance_km: number | null;
  eta_minutes: number | null;
  service_fee: number | null;
  vendor_service_fee?: number | null;
  rider_pay?: number | null;
};

type AvailableTask = {
  task_type: 'single' | 'batch' | 'recovery';
  task_key: string;
  recovery_job_id?: string;
  vendor_name?: string | null;
  vendor_number?: string | null;
  rider_pay?: number | null;
  order_id?: string;
  order_number?: string;
  vendor_order_number?: string | null;
  batch_number?: string | null;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  customer_name?: string;
  delivery_address?: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  distance_km?: number | null;
  eta_minutes?: number | null;
  service_fee?: number | null;
  schedule_type: string;
  scheduled_date: string | null;
  window_start: string | null;
  window_end: string | null;
  created_at: string;
  orders?: Stop[];
  routeOrder?: Stop[];
  roadKm?: number | null;
  roadMinutes?: number | null;
};

type ActiveTask = {
  id: string;
  task_type: string;
  status: string;
  accepted_at: string;
  batch_id: string | null;
  delivery_deadline_at?: string | null;
};

type TaskStop = {
  id: string;
  order_id: string;
  stop_sequence: number;
  stop_status: string;
  order?: {
    order_number: string;
    vendor_order_number?: string | null;
    customer_name: string;
    delivery_address: string;
    vendor_serial?: number | null;
  };
};

type HistoryTask = {
  id: string;
  task_type: string;
  status: string;
  accepted_at: string;
  delivered_at: string | null;
};

type RiderTaskEvent = {
  id: string;
  task_id: string;
  event_type: string;
  event_note: string | null;
  created_at: string;
};

type Tab = 'available' | 'active' | 'history' | 'earnings' | 'help' | 'profile' | 'alerts';


const ARABIC_COPY: Record<string, string> = {
  'RIDER APP':'تطبيق السائق',
  'Current':'الحالية','Your earnings':'أرباحك','Distance':'المسافة','Orders':'الطلبات',
  'Waiting for approval':'بانتظار الاعتماد',
  'Approved riders can accept jobs. You can browse in the meantime.':'يمكن للسائقين المعتمدين قبول المهام. يمكنك التصفح في الوقت الحالي.',
  'Resume current delivery':'متابعة التوصيل الحالي','IN PROGRESS':'قيد التنفيذ','Help & training':'المساعدة والتدريب',
  'Instant':'فوري','Same day':'في اليوم نفسه','Recent earnings':'آخر الأرباح','No earnings recorded yet.':'لا توجد أرباح مسجلة بعد.',
  'Open help articles, training guides and support contacts.':'افتح مقالات المساعدة وأدلة التدريب وجهات الدعم.',
  'Packages':'الطرود','Pickup stage':'مرحلة الاستلام','Delivery stage':'مرحلة التوصيل',
  'PICKUP':'الاستلام',
  'DELIVERY':'التوصيل',
  'No active delivery':'لا توجد مهمة توصيل نشطة',
  'Your active delivery':'مهمة التوصيل الحالية',
  'DELIVERY STOPS':'محطات التوصيل',
  'Confirm pickup':'تأكيد الاستلام',
  'Mark delivered':'تأكيد التسليم',
  'Skip pickup':'تخطي الاستلام',
  'ACTIVE DELIVERY · CONTINUE':'التوصيل النشط · متابعة',
  'Return to delivery workflow →':'العودة إلى سير التوصيل ←',
  'No available deliveries':'لا توجد طلبات توصيل متاحة',
  'New delivery opportunities will appear here.':'ستظهر فرص التوصيل الجديدة هنا.',
  'My earnings & payouts':'أرباحي والمدفوعات',
  'REQUEST A WITHDRAWAL':'طلب سحب',
  'PAYOUT HISTORY':'سجل المدفوعات',
  'No payout records yet.':'لا توجد سجلات مدفوعات بعد.',
  'Personal & vehicle profile':'الملف الشخصي والمركبة',
  'Profile':'الملف الشخصي',
  'Keep your personal and vehicle information accurate so RABTA can identify and contact you.':'يرجى التأكد من دقة بياناتك الشخصية وبيانات المركبة حتى تتمكن ربط من التحقق من هويتك والتواصل معك.',
  'VEHICLE TYPE':'نوع المركبة',
  'Compliance documents':'مستندات التحقق',
  'Upload clear images of both sides of your Civil ID and a current profile photo. Documents are stored privately for authorized compliance review.':'ارفع صورًا واضحة لوجهي البطاقة المدنية وصورة شخصية حديثة. تُحفظ المستندات بشكل خاص لمراجعتها من فريق الامتثال المخوّل.',
  'Account details':'تفاصيل الحساب',
  'Payouts':'المدفوعات',
  'Manage the bank or WAMD destination used for rider payouts.':'إدارة الحساب البنكي أو وجهة وامض المستخدمة لتحويل مستحقات السائق.',
  'PAYOUT METHOD':'طريقة الدفع',
  'ACCOUNT HOLDER':'صاحب الحساب',
  'WAMD NUMBER':'رقم وامض',
  'BANK NAME':'اسم البنك',
  'IBAN':'الآيبان',
  'Sign out':'تسجيل الخروج',
  'Notifications':'الإشعارات',
  'Mark all as read':'تحديد الكل كمقروء',
  'No notifications yet.':'لا توجد إشعارات حتى الآن.',
  'Home':'الرئيسية',
  'Jobs':'المهام',
  'History':'السجل',
  'Earnings':'الأرباح',
  'Help':'المساعدة',
  'Account':'الحساب',
  'Available balance:':'الرصيد المتاح:',
  'Reserved / processing:':'محجوز / قيد المعالجة:',
  'Total paid:':'إجمالي المدفوع:',
  'Amount in KWD':'المبلغ بالدينار الكويتي',
  'Submit withdrawal request':'إرسال طلب السحب',
  'Full name':'الاسم الكامل',
  'CIVIL ID NUMBER':'رقم البطاقة المدنية',
  'NATIONALITY':'الجنسية',
  'WHATSAPP NUMBER':'رقم واتساب',
  'VEHICLE REGISTRATION NUMBER':'رقم تسجيل المركبة',
  'Car':'سيارة',
  'Bike':'دراجة',
  'Uploaded ✓':'تم الرفع ✓',
  'Not uploaded':'لم يتم الرفع',
  'Replace':'استبدال',
  'Upload':'رفع',
  'Civil ID front':'الوجه الأمامي للبطاقة المدنية',
  'Civil ID back':'الوجه الخلفي للبطاقة المدنية',
  'Rider profile photo':'الصورة الشخصية للسائق',
  'Save profile':'حفظ الملف الشخصي',
  'Save account details':'حفظ تفاصيل الحساب',
  'Save':'حفظ',
  'Saving…':'جارٍ الحفظ…',
  'Please wait…':'يرجى الانتظار…',
  'Account preferences':'تفضيلات الحساب',
  'Back':'رجوع',
  'pending':'قيد الانتظار',
  'approved':'معتمد',
  'rejected':'مرفوض',
  'unsubmitted':'لم يتم التقديم',
  'not submitted':'لم يتم التقديم',
  'submitted':'تم التقديم',
  'accepted':'مقبول',
  'picked_up':'تم الاستلام',
  'picked up':'تم الاستلام',
  'in_progress':'قيد التنفيذ',
  'in progress':'قيد التنفيذ',
  'review_required':'يتطلب المراجعة',
  'review required':'يتطلب المراجعة',
  'delivered':'تم التسليم',
  'returned':'تم الإرجاع',
  'cancelled':'ملغي',
  'Task accepted successfully.':'تم قبول المهمة بنجاح.',
  'Task updated successfully.':'تم تحديث المهمة بنجاح.',
  'No completed task history yet.':'لا يوجد سجل للمهام المكتملة بعد.',
  'Completed deliveries will appear below.':'ستظهر عمليات التوصيل المكتملة أدناه.',
  'Active task':'مهمة نشطة',
  'Bulk delivery':'توصيل جماعي',
  'Delivery task':'مهمة توصيل',
  'Available deliveries':'طلبات التوصيل المتاحة',
  'Please sign in again.':'يرجى تسجيل الدخول مرة أخرى.',
  'Ready to save':'جاهز للحفظ',
  'Profile photo':'الصورة الشخصية',
  'Add ':'إضافة ',
  'Take a new photo or choose an existing image.':'التقط صورة جديدة أو اختر صورة موجودة.',
  'Take photo':'التقاط صورة',
  'Choose image':'اختيار صورة',
  'Camera permission is required to take this photo.':'يلزم السماح باستخدام الكاميرا لالتقاط هذه الصورة.',
  'Photo library permission is required.':'يلزم السماح بالوصول إلى مكتبة الصور.',
  'The selected image could not be read. Please try again.':'تعذرت قراءة الصورة المحددة. يرجى المحاولة مرة أخرى.',
  'Image selected. Press Save to securely update your compliance documents.':'تم اختيار الصورة. اضغط حفظ لتحديث مستندات التحقق بشكل آمن.',
  'Personal and vehicle details saved.':'تم حفظ البيانات الشخصية وبيانات المركبة.',
  'Compliance documents saved securely.':'تم حفظ مستندات التحقق بشكل آمن.',
  'Payout account details saved. Changes remain subject to verification.':'تم حفظ بيانات حساب الدفع. وتظل التغييرات خاضعة للتحقق.',
  'Enter the account holder name and WAMD number before saving.':'أدخل اسم صاحب الحساب ورقم وامض قبل الحفظ.',
  'Enter the account holder name, bank name and IBAN before saving.':'أدخل اسم صاحب الحساب واسم البنك ورقم الآيبان قبل الحفظ.',
  'Enter a valid withdrawal amount.':'أدخل مبلغ سحب صحيحًا.',
  'Withdrawal request submitted.':'تم إرسال طلب السحب.',
  'Your Rider account must be approved before accepting deliveries.':'يجب اعتماد حساب السائق قبل قبول طلبات التوصيل.',
  'Complete your active task before accepting another.':'أكمل مهمتك النشطة قبل قبول مهمة أخرى.',
  'Confirm task acceptance':'تأكيد قبول المهمة',
  'By accepting, you commit to completing this delivery or every delivery in the batch. You cannot cancel an accepted task yourself. Emergencies require RABTA platform review and approval. Do you agree?':'بقبولك المهمة، فإنك تلتزم بإكمال هذا التوصيل أو جميع عمليات التوصيل ضمن المجموعة. لا يمكنك إلغاء المهمة المقبولة بنفسك. تتطلب الحالات الطارئة مراجعة وموافقة منصة ربط. هل توافق؟',
  'Go back':'رجوع',
  'I agree and accept':'أوافق وأقبل',
  'The delivery order ID is missing.':'معرّف طلب التوصيل غير موجود.',
  'This batch has no delivery stops.':'لا تحتوي هذه المجموعة على محطات توصيل.',
  'Every batch destination needs a map location before acceptance.':'يجب تحديد موقع على الخريطة لكل وجهة في المجموعة قبل القبول.',
  'Single delivery':'توصيل فردي',
  'Distance pending':'المسافة قيد الحساب',
  'Vendor pickup':'استلام من المتجر',
  'Customer delivery':'توصيل للعميل',
  'Delivery stop ':'محطة التوصيل ',
  'Address unavailable':'العنوان غير متاح',
  'Date pending':'التاريخ قيد التحديد',
  'Instant / same-day delivery':'توصيل فوري / في اليوم نفسه',
  'Please wait...':'يرجى الانتظار...',
  'Accept delivery':'قبول التوصيل',
  'Start delivery':'بدء التوصيل',
  'Confirm package pickup':'تأكيد استلام الطرد',
  'this package':'هذه الشحنة',
  'Package pickup confirmed.':'تم تأكيد استلام الطرد.',
  'Vendor has no order':'لا يوجد طلب لدى المتجر',
  'Wrong order supplied':'تم تسليم طلب غير صحيح',
  'Vendor gave incorrect address':'قدم المتجر عنوانًا غير صحيح',
  'Vendor refuses to release order':'يرفض المتجر تسليم الطلب',
  'Vendor is closed':'المتجر مغلق',
  'Order already picked up':'تم استلام الطلب مسبقًا',
  'Vendor mistreatment':'سوء معاملة من المتجر',
  'Unsafe pickup situation':'ظروف استلام غير آمنة',
  'Vehicle breakdown':'تعطل المركبة',
  'Accident/emergency':'حادث / حالة طارئة',
  'Other':'أخرى',
  'Why are you skipping this pickup?':'لماذا تريد تخطي عملية الاستلام؟',
  'Select the reason that best describes the situation.':'اختر السبب الذي يصف الحالة بشكل أفضل.',
  'Pickup skip request recorded.':'تم تسجيل طلب تخطي الاستلام.',
  'Confirm delivery':'تأكيد التوصيل',
  'Delivered successfully':'تم التسليم بنجاح',
  'Delivery completion recorded.':'تم تسجيل إكمال التوصيل.',
  'Open your active delivery workflow':'فتح سير مهمة التوصيل النشطة',
  'Open notifications':'فتح الإشعارات',
  'Training guides will appear here when published by RABTA.':'ستظهر أدلة التدريب هنا عند نشرها من ربط.',
  'Support hours: ':'ساعات الدعم: ',
  'Hello RABTA Support, I need help with my rider account.':'مرحبًا فريق دعم ربط، أحتاج إلى المساعدة بشأن حساب السائق.',
  'Could not open WhatsApp on this device.':'تعذر فتح واتساب على هذا الجهاز.',
  'WhatsApp support':'دعم واتساب',
  'RABTA Rider Support':'دعم سائقي ربط',
  'Could not open your email app.':'تعذر فتح تطبيق البريد الإلكتروني.',
  'Email support':'دعم البريد الإلكتروني',
  'RABTA support contact details will appear here when configured by an authorized administrator.':'ستظهر بيانات التواصل مع دعم ربط هنا بعد إعدادها من مسؤول مخوّل.',
  'Your account is awaiting approval. You may browse available deliveries, but cannot accept tasks yet.':'حسابك بانتظار الاعتماد. يمكنك تصفح طلبات التوصيل المتاحة، لكن لا يمكنك قبول المهام حتى الآن.',
  'Accepted:':'تاريخ القبول:',
  'Delivered:':'تاريخ التسليم:',
  'Stop ':'المحطة ',
  'Order ':'الطلب ',
  'Distance:':'المسافة:',
  'New delivery opportunities':'فرص توصيل جديدة',
  'New delivery opportunity':'فرصة توصيل جديدة',
  'A new order has entered the RABTA delivery queue. Open the app to check availability.':'تمت إضافة طلب جديد إلى قائمة توصيل ربط. افتح التطبيق للتحقق من توفره.',
  'Have you successfully delivered ':'هل أكملت تسليم ',
  ' to the customer?':' إلى العميل بنجاح؟',
  'No active task':'لا توجد مهمة نشطة',
  'Accepted deliveries will appear here.':'ستظهر عمليات التوصيل المقبولة هنا.',
  'Delivery stop':'محطة التوصيل',
  'Cancel':'إلغاء',
  'RABTA update':'تحديث من ربط',
  'Back to previous section':'العودة إلى القسم السابق',
  'FULL NAME':'الاسم الكامل',
  'Delivery':'التوصيل',
  'View':'عرض',
  'details':'التفاصيل',
  'delivery stops':'محطات التوصيل',
  'Scheduled: ':'مجدول: ',
  'Delivery window: ':'فترة التوصيل: ',
  'To pickup: ':'إلى موقع الاستلام: ',
  'Delivery is in progress. Complete each stop using the delivery workflow.':'عملية التوصيل قيد التنفيذ. أكمل كل محطة باستخدام خطوات التوصيل.',
  'Have you collected ':'هل استلمت ',
  ' from the vendor?':' من المتجر؟',
  'Your Rider account is awaiting approval.':'حساب السائق الخاص بك بانتظار الاعتماد.',

  'Accept order':'قبول الطلب',
  'Bulk order':'طلب جماعي',
  'orders':'طلبات',
  'Vendor details':'بيانات المتجر',
  'Call vendor':'اتصال بالمتجر',
  'WhatsApp vendor':'واتساب المتجر',
  'Navigate to pickup':'التنقل إلى موقع الاستلام',
  'Packages to collect':'الطرود المطلوب استلامها',
  'collected':'تم استلامها',
  'Pick up':'استلام',
  'Skip / report issue':'تخطي / الإبلاغ عن مشكلة',
  'Pickup confirmed':'تم تأكيد الاستلام',
  'Reported / skipped':'تم الإبلاغ / التخطي',
  'Collect from vendor':'استلام من المتجر',
  'Deliver orders':'توصيل الطلبات',
  'Start deliveries':'بدء التوصيل',
  'Drop off':'تسليم',
  'Report issue / request assistance':'الإبلاغ عن مشكلة / طلب المساعدة',
  'Customer details':'بيانات العميل',
  'Call customer':'اتصال بالعميل',
  'WhatsApp customer':'واتساب العميل',
  'Navigate to customer':'التنقل إلى العميل',
  'Contact Customer Care':'التواصل مع خدمة العملاء',
  'Customer contact is available after the pickup stage is resolved.':'تتوفر بيانات العميل بعد إكمال مرحلة الاستلام.',
  'This will pause the task and send it to RABTA for review.':'سيتم إيقاف المهمة مؤقتًا وإرسالها إلى ربط للمراجعة.',
  'Task sent to RABTA for review.':'تم إرسال المهمة إلى ربط للمراجعة.',
  'No packages remain for delivery.':'لا توجد طرود متبقية للتوصيل.',
  'Pickup map unavailable':'خريطة موقع الاستلام غير متاحة',
  'Vendor contact unavailable':'بيانات اتصال المتجر غير متاحة',
  'Customer contact unavailable':'بيانات اتصال العميل غير متاحة',
  'Request address change':'طلب تغيير العنوان',
  'Request return to vendor':'طلب إرجاع إلى المتجر',
  'Confirm return at vendor':'تأكيد الإرجاع لدى المتجر',
  'Customer Care has authorized a return. Return this package to the vendor location.':'وافقت خدمة العملاء على الإرجاع. يرجى إعادة هذه الشحنة إلى موقع المتجر.',
  'New customer delivery address':'عنوان التسليم الجديد للعميل',
  'Enter the updated address':'أدخل العنوان المحدّث',
  'Pin the new address on the map. Customer Care approval is required before the rider can continue.':'حدد العنوان الجديد على الخريطة. يلزم اعتماد خدمة العملاء قبل أن يتمكن السائق من المتابعة.',
  'Submit address change for review':'إرسال طلب تغيير العنوان للمراجعة',
  'Customer unavailable':'العميل غير متاح',
  'Customer not answering':'العميل لا يجيب','Incorrect customer mobile / WhatsApp number':'رقم هاتف العميل أو واتساب غير صحيح',
  'Recovery delivery':'توصيل استبدال','Replacement Rider handover':'تسليم إلى سائق بديل',
  'Account temporarily suspended':'تم تعليق الحساب مؤقتًا','Your account cannot accept new tasks until ':'لا يمكن لحسابك قبول مهام جديدة حتى ','Contact Customer Care if you believe this decision is incorrect.':'تواصل مع خدمة العملاء إذا كنت تعتقد أن هذا القرار غير صحيح.',
  'Reason:':'السبب:','Stage:':'المرحلة:','Customer Care decision:':'قرار خدمة العملاء:','Review note:':'ملاحظة المراجعة:','Note:':'ملاحظة:','Case reference:':'مرجع الحالة:','Extra time (minutes):':'الوقت الإضافي (بالدقائق):','Updated deadline:':'الموعد النهائي المحدّث:','Original Rider share (KWD):':'حصة السائق الأصلي (د.ك):','Replacement Rider share (KWD):':'حصة السائق البديل (د.ك):','Open map':'افتح الخريطة',
  'Your task is paused. Meet the replacement Rider at the shared location and confirm the physical handover together.':'تم إيقاف مهمتك مؤقتًا. قابل السائق البديل في الموقع المحدد وأكد تسليم الطرد معه.',
  'Waiting for an eligible replacement Rider to accept.':'بانتظار قبول سائق بديل مؤهل.',
  'Confirm physical handover':'تأكيد التسليم الفعلي','Handover confirmation recorded':'تم تسجيل تأكيد التسليم',
  'Confirm handover before pickup':'أكد التسليم قبل استلام الطرد',
  'Recovery handover':'تسليم مهمة الاستبدال','Your recovery earning: ':'أجرك من مهمة الاستبدال: ',
  'Your share after successful delivery: ':'حصتك بعد إتمام التوصيل: ',
  'Vendor closed – request Customer Care instructions':'المتجر مغلق – اطلب تعليمات خدمة العملاء',
  'Customer Care instructions':'تعليمات خدمة العملاء','I have read these instructions':'قرأت هذه التعليمات',
  'Instructions acknowledged.':'تم تأكيد قراءة التعليمات.','Vendor closed during return':'المتجر مغلق عند الإرجاع',
  'Your report reached Customer Care. Wait for further instructions before proceeding.':'وصل بلاغك إلى خدمة العملاء. انتظر تعليمات إضافية قبل المتابعة.',
  'Call original Rider':'اتصل بالسائق الأصلي','WhatsApp original Rider':'راسل السائق الأصلي عبر واتساب',
  'Call replacement Rider':'اتصل بالسائق البديل','WhatsApp replacement Rider':'راسل السائق البديل عبر واتساب',
  'Choose the reason. Non-response, unavailability, and an incorrect contact number require both a phone call and WhatsApp attempt within the last 30 minutes.':'اختر السبب. يتطلب عدم الرد أو عدم التوفر أو رقم الاتصال غير الصحيح إجراء مكالمة ومحاولة واتساب خلال آخر 30 دقيقة.',
  'Customer requested return':'العميل طلب الإرجاع',
  'Customer refused delivery':'العميل رفض الاستلام',
  'Unsafe delivery location':'موقع التسليم غير آمن',
  'Choose the reason. Customer unavailability requires a phone call and WhatsApp attempt within the last 30 minutes.':'اختر السبب. يتطلب عدم توفر العميل محاولة اتصال هاتفي ومحاولة عبر واتساب خلال آخر 30 دقيقة.',
  'For customer unavailability, record both a phone call and a WhatsApp contact attempt within the last 30 minutes before requesting a return.':'عند عدم توفر العميل، يجب تسجيل محاولة اتصال هاتفي ومحاولة واتساب خلال آخر 30 دقيقة قبل طلب الإرجاع.',
  'Customer Care authorized this one-time action. The decision has been recorded.':'اعتمدت خدمة العملاء هذا الإجراء لمرة واحدة. تم تسجيل القرار.',

  'Location verification failed':'تعذر التحقق من الموقع',
  'Request Customer Care':'طلب مساعدة خدمة العملاء',
  'Try again':'إعادة المحاولة',
  'Location permission is required to confirm pickup or delivery. You can request Customer Care assistance if permission cannot be granted.':'يلزم السماح بالوصول إلى الموقع لتأكيد الاستلام أو التسليم. يمكنك طلب مساعدة خدمة العملاء إذا تعذر منح الإذن.',
  'Turn on device location services, then try again or request Customer Care assistance.':'يرجى تشغيل خدمات الموقع على الجهاز ثم المحاولة مجدداً أو طلب مساعدة خدمة العملاء.',
  'The device reported a simulated GPS location. Please use a genuine location fix or request Customer Care assistance.':'أبلغ الجهاز عن موقع GPS محاكى. يرجى استخدام موقع حقيقي أو طلب مساعدة خدمة العملاء.',
  'GPS accuracy could not be verified. Try again or request Customer Care assistance.':'تعذر التحقق من دقة GPS. يرجى المحاولة مجدداً أو طلب مساعدة خدمة العملاء.',
  'Customer Care request submitted. Reference: ':'تم إرسال طلب خدمة العملاء. المرجع: ',
  'Skipping does not cancel the order.':'تخطي المحطة لا يعني إلغاء الطلب.',
  'Item unavailable':'المنتج غير متوفر',
  'Customer already collected item':'استلم العميل المنتج بالفعل',
  'Vendor unable to prepare order':'المتجر غير قادر على تجهيز الطلب',
  'Vendor operational issue':'مشكلة تشغيلية لدى المتجر',
  'Previous':'السابق',
  'Next':'التالي',
  'Navigate':'التنقل',
  'Customer unreachable':'تعذر الوصول إلى العميل',
  'Unsafe location':'موقع غير آمن',
  'Wrong address':'عنوان غير صحيح',
  'Accident or emergency':'حادث أو حالة طارئة',
  'Order':'الطلب',

  'VENDOR DETAILS':'بيانات المتجر',
  'CUSTOMER DELIVERY':'توصيل العميل',
  'Bulk':'جماعي',
  'Single':'فردي',
  'Awaiting vendor handover':'بانتظار تسليم المتجر',
  'Task under RABTA review':'المهمة قيد مراجعة ربط',
  'This task is paused while RABTA reviews the reported issue.':'تم إيقاف هذه المهمة مؤقتًا أثناء مراجعة ربط للمشكلة المُبلغ عنها.',
  'Pickup stage resolved':'تم إنهاء مرحلة الاستلام',
  'All pickup decisions are recorded. Start the delivery route when you are ready.':'تم تسجيل جميع قرارات الاستلام. ابدأ مسار التوصيل عندما تكون جاهزًا.',
  'Customer names, phone numbers and delivery addresses remain hidden until the entire pickup stage is resolved.':'تظل أسماء العملاء وأرقام هواتفهم وعناوين التوصيل مخفية حتى اكتمال مرحلة الاستلام بالكامل.',
  'Contact number unavailable':'رقم الاتصال غير متاح',
  'Could not start a phone call.':'تعذر بدء المكالمة الهاتفية.',
  'Could not open navigation on this device.':'تعذر فتح تطبيق الملاحة على هذا الجهاز.',
};
const ARABIC_COPY_KEYS = Object.keys(ARABIC_COPY).sort((a,b)=>b.length-a.length);
function localizeRiderCopy(value: string, language: 'en' | 'ar') {
  if (language !== 'ar') return value;
  if (ARABIC_COPY[value]) return ARABIC_COPY[value];
  return ARABIC_COPY_KEYS.reduce((result,key)=>result.includes(key) ? result.split(key).join(ARABIC_COPY[key]) : result, value);
}
function Text(props: React.ComponentProps<typeof NativeText>) {
  const { language, isRTL } = useRabtaPreferences();
  const children = React.Children.map(props.children, child =>
    typeof child === 'string' ? localizeRiderCopy(child, language) : child
  );
  return <NativeText {...props} style={[{ writingDirection: isRTL ? 'rtl' : 'ltr', textAlign: isRTL ? 'right' : 'left' }, props.style]}>{children}</NativeText>;
}
function TextInput(props: React.ComponentProps<typeof NativeTextInput>) {
  const { language, isRTL } = useRabtaPreferences();
  const ltrField = props.keyboardType === 'email-address' || props.keyboardType === 'phone-pad' ||
    props.keyboardType === 'number-pad' || props.keyboardType === 'decimal-pad' ||
    props.secureTextEntry || props.autoCapitalize === 'none' || props.autoCapitalize === 'characters';
  return <NativeTextInput {...props}
    placeholder={typeof props.placeholder === 'string' ? localizeRiderCopy(props.placeholder, language) : props.placeholder}
    style={[{ writingDirection: ltrField ? 'ltr' : isRTL ? 'rtl' : 'ltr', textAlign: ltrField ? 'left' : isRTL ? 'right' : 'left' }, props.style]}
  />;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function Button({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { isDark, isRTL } = useRabtaPreferences();
  const styles = createRiderStyles(isDark, isRTL);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, pressed && !disabled && styles.buttonPressed, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export default function RiderDashboard({ canAcceptTasks, onSignOut }: Props) {
  const { language, isRTL, t, isDark } = useRabtaPreferences();
  const styles = createRiderStyles(isDark, isRTL);
  const [tab, setTab] = useState<Tab>('available');
  const previousTabRef = useRef<Tab>('available');
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [pendingDocuments, setPendingDocuments] = useState<Partial<Record<'civil_id_front_path' | 'civil_id_back_path' | 'profile_photo_path', { base64: string; mimeType: string }>>>({});
  const [vendorDetails, setVendorDetails] = useState<Record<string, any>>({});
  const [customerContacts, setCustomerContacts] = useState<Record<string, { name: string; mobile: string }>>({});
  const [activeStopIndex, setActiveStopIndex] = useState(0);
  const [deliveryChangeStates, setDeliveryChangeStates] = useState<Record<string, any>>({});
  const [vendorReturnIssues, setVendorReturnIssues] = useState<Record<string, any>>({});
  const [addressChangeOpenFor, setAddressChangeOpenFor] = useState<string | null>(null);
  const [addressChangeAddress, setAddressChangeAddress] = useState('');
  const [addressChangeLat, setAddressChangeLat] = useState<number | null>(null);
  const [addressChangeLng, setAddressChangeLng] = useState<number | null>(null);
  const deliveryTouchStartX = useRef<number | null>(null);
  const [available, setAvailable] = useState<AvailableTask[]>([]);
  const [recoveryAvailable, setRecoveryAvailable] = useState<AvailableTask[]>([]);
  const [recoveryDetails, setRecoveryDetails] = useState<Record<string, any> | null>(null);
  const seenRecoveryIds = useRef<Set<string> | null>(null);
  const activeStatusRef = useRef<Record<string, string>>({});
  const recoveryStatusRef = useRef<Record<string, string>>({});
  const vendorReturnStatusRef = useRef<Record<string, string>>({});
  const [active, setActive] = useState<ActiveTask | null>(null);
  const [stops, setStops] = useState<TaskStop[]>([]);
  const [history, setHistory] = useState<HistoryTask[]>([]);
  const [historyEvents, setHistoryEvents] = useState<Record<string, RiderTaskEvent[]>>({});
  const [earningRows, setEarningRows] = useState<Record<string, any>[]>([]);
  const [historyRefs, setHistoryRefs] = useState<Record<string, { label?: string | null; orders?: { vendor_order_number?: string | null; rbt?: string | null }[] }>>({});
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [profile, setProfile] = useState<Record<string, any>>({});
  const [payout, setPayout] = useState<Record<string, any>>({});
  const [payoutOverview, setPayoutOverview] = useState<Record<string, any>>({});
  const [payoutHistory, setPayoutHistory] = useState<Record<string, any>[]>([]);
  const [notifications, setNotifications] = useState<Record<string, any>[]>([]);
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);
  const [supportSettings, setSupportSettings] = useState<Record<string,string>>({});
  const [helpArticles, setHelpArticles] = useState<Record<string, any>[]>([]);
  const [expandedHelpArticle, setExpandedHelpArticle] = useState<string | null>(null);
  const riderApproved = canAcceptTasks || profile.verification_status === 'approved';
  const complianceKinds = ['civil_id_front_path','civil_id_back_path','profile_photo_path'] as const;
  const hasAllComplianceImages = complianceKinds.every(kind => Boolean(pendingDocuments[kind] || profile[kind]));
  const hasPendingComplianceChanges = complianceKinds.some(kind => Boolean(pendingDocuments[kind]));
  const needsInitialVerificationSubmission = !profile.civil_id_submitted_at && profile.verification_status !== 'approved' && Boolean(String(profile.civil_id_number ?? '').trim());
  const canSaveCompliance = hasAllComplianceImages && (hasPendingComplianceChanges || needsInitialVerificationSubmission);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (tab === 'alerts') scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [tab]);

  useEffect(() => {
    if (tab !== 'help') return;
    let alive = true;
    void Promise.all([
      supabase.rpc('rider_list_help_articles'),
      supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key',[
        'support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar'
      ]),
    ]).then(([helpResult,supportResult]) => {
      if (!alive) return;
      if (helpResult.error) setError(helpResult.error.message);
      else setHelpArticles((helpResult.data ?? []) as Record<string, any>[]);
      if (supportResult.error) setError(supportResult.error.message);
      else setSupportSettings(Object.fromEntries((supportResult.data ?? []).map((item:any)=>[
        item.setting_key,String(item.setting_value ?? '')
      ])));
    });
    return () => { alive = false; };
  }, [tab]);

  const refresh = useCallback(async () => {
    setError('');
    setRefreshing(true);

    try {
      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError || !auth.user) {
        throw authError ?? new Error('Please sign in again.');
      }

      const userId = auth.user.id;

      const results = await Promise.all([
        supabase.rpc('rider_available_tasks'),
        supabase
          .from('rider_tasks')
          .select('*')
          .eq('rider_user_id', userId)
          .in('status', [
            'accepted',
            'picked_up',
            'in_progress',
            'review_required',
          ])
          .maybeSingle(),
        supabase
          .from('rider_tasks')
          .select('*')
          .eq('rider_user_id', userId)
          .in('status', ['delivered', 'returned', 'cancelled'])
          .order('accepted_at', { ascending: false }),
        supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key',['support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar']),
        supabase.rpc('rider_list_help_articles'),
      ]);

      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;
      if (results[2].error) throw results[2].error;
      if (results[3].error) throw results[3].error;
      if (results[4].error) throw results[4].error;

      const { data: currentProfile, error: profileError } = await supabase.from('rider_profiles').select('*').eq('user_id', userId).maybeSingle();
      if (profileError) throw profileError;
      setProfile((currentProfile ?? {}) as Record<string, any>);

      setAvailable((results[0].data ?? []) as AvailableTask[]);
      const recoveryFeed = await supabase.rpc('rider_available_recovery_tasks');
      if (!recoveryFeed.error) {
        const nextRecovery = (recoveryFeed.data ?? []) as AvailableTask[];
        const nextIds = new Set(nextRecovery.map(item => String(item.recovery_job_id ?? item.task_key)));
        if (seenRecoveryIds.current !== null) {
          const seen = seenRecoveryIds.current;
          const newlyPublished = nextRecovery.filter(item => !seen.has(String(item.recovery_job_id ?? item.task_key)));
          if (newlyPublished.length) {
            void Notifications.scheduleNotificationAsync({
              content: {
                title: 'New recovery delivery',
                body: 'A replacement handover task is available. Open RABTA Rider to review it.',
                sound: 'default',
                ...(Platform.OS === 'android' ? { channelId: 'rider-deliveries' } : {}),
              },
              trigger: null,
            }).catch(() => undefined);
          }
        }
        seenRecoveryIds.current = nextIds;
        setRecoveryAvailable(nextRecovery);
      }
      const activeTaskRow = (results[1].data ?? null) as ActiveTask | null;
      if (activeTaskRow) activeStatusRef.current[activeTaskRow.id] = activeTaskRow.status;
      setActive(activeTaskRow);
      setHistory((results[2].data ?? []) as HistoryTask[]);
      // The event table is protected by the rider-own-events RLS policy. Keep this
      // supplemental query non-blocking so a history permission issue cannot hide jobs.
      setHistoryEvents({});
      const eventResult = await supabase
        .from('rider_task_events')
        .select('id,task_id,event_type,event_note,created_at')
        .eq('rider_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(250);
      if (!eventResult.error) {
        const grouped: Record<string, RiderTaskEvent[]> = {};
        for (const event of (eventResult.data ?? []) as RiderTaskEvent[]) {
          (grouped[event.task_id] ??= []).push(event);
        }
        setHistoryEvents(grouped);
      }
      const earnResult = await supabase.rpc('rider_my_earnings', { p_limit: 50 });
      if (!earnResult.error) setEarningRows((earnResult.data ?? []) as Record<string, any>[]);
      // Reference numbers for History cards (non-blocking: cards still render without them).
      const refResult = await supabase.rpc('rider_task_history', { p_limit: 200 });
      if (!refResult.error) {
        setHistoryRefs(Object.fromEntries(((refResult.data ?? []) as any[]).map(row => [String(row.task_id), { label: row.label, orders: row.orders }])));
      }
      setSupportSettings(Object.fromEntries((results[3].data ?? []).map((item:any)=>[item.setting_key,String(item.setting_value ?? '')])));
      setHelpArticles((results[4].data ?? []) as Record<string, any>[]);

      const activeTask = results[1].data as ActiveTask | null;

      if (activeTask) {
        const [{ data: detailData, error: detailError }, { data: vendorData, error: vendorError }] = await Promise.all([
          supabase.rpc('rider_task_details', { p_task_id: activeTask.id }),
          supabase.rpc('rider_task_vendor', { p_task_id: activeTask.id }),
        ]);
        if (detailError) throw detailError;
        if (vendorError) throw vendorError;
        const recoveryResult = await supabase.rpc('rider_recovery_details_for_task', { p_task_id: activeTask.id });
        const recovery = recoveryResult.error ? null : recoveryResult.data as Record<string, any>;
        if (recovery?.recovery_job_id) recoveryStatusRef.current[String(recovery.recovery_job_id)] = String(recovery.status ?? '');
        setRecoveryDetails(recovery);
        const nextStops = (detailData ?? []) as TaskStop[];
        setStops(nextStops);
        setVendorDetails(recovery?.role === 'replacement' ? {
          vendor_name: recovery.original_rider_name || 'Original Rider',
          vendor_phone: recovery.pickup_contact_phone,
          vendor_whatsapp: recovery.pickup_contact_phone,
          pickup_address: recovery.pickup_address,
          pickup_lat: recovery.pickup_lat,
          pickup_lng: recovery.pickup_lng,
          pickup_instructions: 'Meet the original Rider at this location and confirm the handover together.',
        } : (vendorData ?? {}) as Record<string, any>);
        const changeRows = await Promise.all(nextStops.map(async stop => {
          const { data, error: changeError } = await supabase.rpc('rider_delivery_change_status', { p_task_id: activeTask.id, p_order_id: stop.order_id });
          return changeError || !data ? null : [stop.order_id, data] as const;
        }));
        const nextChangeStates: Record<string, any> = {};
        for (const row of changeRows) if (row) nextChangeStates[row[0]] = row[1];
        setDeliveryChangeStates(nextChangeStates);
        const vendorReturnRows = await Promise.all(nextStops.map(async stop => {
          const { data, error: issueError } = await supabase.rpc('rider_vendor_closed_return_status', {
            p_task_id: activeTask.id, p_order_id: stop.order_id,
          });
          return issueError || !data || data.status === 'none' ? null : [stop.order_id, data] as const;
        }));
        const nextVendorReturnIssues: Record<string, any> = {};
        for (const row of vendorReturnRows) if (row) {
          nextVendorReturnIssues[row[0]] = row[1];
          vendorReturnStatusRef.current[row[0]] = String(row[1].status ?? '');
        }
        setVendorReturnIssues(nextVendorReturnIssues);
        const pickupResolved = nextStops.length > 0 && nextStops.every(stop =>
          ['picked_up', 'delivered', 'failed', 'returned', 'skipped'].includes(stop.stop_status)
        );
        if (pickupResolved && ['picked_up', 'in_progress', 'review_required'].includes(activeTask.status)) {
          const contactRows = await Promise.all(nextStops
            .filter(stop => ['picked_up', 'delivered', 'failed', 'returned'].includes(stop.stop_status))
            .map(async stop => {
              const { data, error: contactError } = await supabase.rpc('rider_order_contact', { p_order_id: stop.order_id });
              return contactError || !data ? null : [stop.order_id, data as { name: string; mobile: string }] as const;
            }));
          const nextContacts: Record<string, { name: string; mobile: string }> = {};
          for (const row of contactRows) {
            if (row) nextContacts[row[0]] = row[1];
          }
          setCustomerContacts(nextContacts);
        } else {
          setCustomerContacts({});
        }
      } else {
        setStops([]);
        setVendorDetails({});
        setRecoveryDetails(null);
        setCustomerContacts({});
        setDeliveryChangeStates({});
        setVendorReturnIssues({});
        setAddressChangeOpenFor(null);
        setActiveStopIndex(0);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const activeStopKey = stops.map(stop => stop.order_id).join('|');
  useEffect(() => {
    if (tab !== 'active' || !active) return;
    let alive = true;
    const pollActiveTask = async () => {
      const { data: taskData, error: taskError } = await supabase
        .from('rider_tasks').select('*').eq('id', active.id).maybeSingle();
      if (!alive) return;
      if (!taskError && taskData) {
        const previousTaskStatus = activeStatusRef.current[active.id] ?? active.status;
        activeStatusRef.current[active.id] = String(taskData.status);
        if (previousTaskStatus === 'review_required' && taskData.status !== 'review_required') {
          void Notifications.scheduleNotificationAsync({
            content: { title: 'Customer Care update', body: taskData.status === 'cancelled' ? 'The recovery handover is complete and your original task is closed.' : 'Your task has been updated. Open RABTA Rider to continue.', sound: 'default' },
            trigger: null,
          }).catch(() => undefined);
        }
        if (['accepted','picked_up','in_progress','review_required'].includes(String(taskData.status))) {
          setActive(taskData as ActiveTask);
        } else {
          await refresh();
          return;
        }
      }

      const { data: recoveryData, error: recoveryError } = await supabase.rpc('rider_recovery_details_for_task', { p_task_id: active.id });
      if (alive && !recoveryError) {
        const recovery = recoveryData as Record<string, any>;
        const recoveryId = String(recovery.recovery_job_id ?? active.id);
        const previousRecoveryStatus = recoveryStatusRef.current[recoveryId];
        recoveryStatusRef.current[recoveryId] = String(recovery.status ?? '');
        if (previousRecoveryStatus === 'assigned' && recovery.status === 'handed_over') {
          void Notifications.scheduleNotificationAsync({
            content: { title: 'Recovery handover complete', body: 'Both Riders confirmed the handover. You may continue the task.', sound: 'default' },
            trigger: null,
          }).catch(() => undefined);
        } else if (previousRecoveryStatus === 'published' && recovery.status === 'assigned' && recovery.role === 'original') {
          void Notifications.scheduleNotificationAsync({
            content: { title: 'Replacement Rider accepted', body: 'A replacement Rider accepted your recovery task. Contact them to arrange the handover.', sound: 'default' },
            trigger: null,
          }).catch(() => undefined);
        }
        setRecoveryDetails(recovery);
      }

      const issueRows = await Promise.all(stops.map(async stop => {
        const { data, error: issueError } = await supabase.rpc('rider_vendor_closed_return_status', {
          p_task_id: active.id, p_order_id: stop.order_id,
        });
        return issueError || !data || data.status === 'none' ? null : [stop.order_id, data] as const;
      }));
      if (alive) {
        const nextIssues: Record<string, any> = {};
        for (const row of issueRows) if (row) {
          nextIssues[row[0]] = row[1];
          const previousIssueStatus = vendorReturnStatusRef.current[row[0]];
          vendorReturnStatusRef.current[row[0]] = String(row[1].status ?? '');
          if (previousIssueStatus === 'pending' && row[1].status === 'instructions_sent') {
            void Notifications.scheduleNotificationAsync({
              content: { title: 'Customer Care instructions received', body: 'Open RABTA Rider to read the instructions for your vendor return.', sound: 'default' },
              trigger: null,
            }).catch(() => undefined);
          }
        }
        setVendorReturnIssues(nextIssues);
      }
    };
    const timer = setInterval(() => void pollActiveTask(), 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [tab, active?.id, activeStopKey]);

  useEffect(() => {
    if (tab !== 'available') return;
    let alive = true;
    const pollRecoveryTasks = async () => {
      const { data, error: recoveryError } = await supabase.rpc('rider_available_recovery_tasks');
      if (!alive || recoveryError) return;
      const next = (data ?? []) as AvailableTask[];
      const ids = new Set(next.map(item => String(item.recovery_job_id ?? item.task_key)));
      if (seenRecoveryIds.current !== null) {
        const seen = seenRecoveryIds.current;
        const added = next.filter(item => !seen.has(String(item.recovery_job_id ?? item.task_key)));
        if (added.length) {
          void Notifications.scheduleNotificationAsync({
            content: {
              title: 'New recovery delivery',
              body: 'A replacement handover task is available. Open RABTA Rider to review it.',
              sound: 'default',
              ...(Platform.OS === 'android' ? { channelId: 'rider-deliveries' } : {}),
            },
            trigger: null,
          }).catch(() => undefined);
        }
      }
      seenRecoveryIds.current = ids;
      setRecoveryAvailable(next);
    };
    const timer = setInterval(() => void pollRecoveryTasks(), 20000);
    return () => { alive = false; clearInterval(timer); };
  }, [tab]);

  useEffect(() => {
    void refresh();
    const configureNotifications = async () => {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('rider-deliveries', {
          name: 'New delivery opportunities',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          vibrationPattern: [0, 300, 150, 300],
          lightColor: RABTA_COLORS.primary,
        });
      }
      const permission = await Notifications.getPermissionsAsync();
      if (permission.status !== 'granted') await Notifications.requestPermissionsAsync();
    };
    void configureNotifications().catch(() => undefined);
    const channel = supabase.channel('rider-available-orders-native')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_orders' }, payload => {
        void refresh();
        if (payload.eventType === 'INSERT') {
          void Notifications.scheduleNotificationAsync({
            content: {
              title: 'New delivery opportunity',
              body: 'A new order has entered the RABTA delivery queue. Open the app to check availability.',
              sound: 'default',
              ...(Platform.OS === 'android' ? { channelId: 'rider-deliveries' } : {}),
            },
            trigger: null,
          }).catch(() => undefined);
        }
      }).on('postgres_changes', { event: '*', schema: 'public', table: 'rider_tasks' }, () => { void refresh(); }).subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  const loadAccount = useCallback(async () => {
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) throw authError ?? new Error('Please sign in again.');
    const [p, destination, overview, history, alerts, support] = await Promise.all([
      supabase.from('rider_profiles').select('*').eq('user_id', auth.user.id).maybeSingle(),
      supabase.rpc('rider_get_payout_destination'),
      supabase.rpc('rider_payout_overview'),
      supabase.rpc('rider_payout_history'),
      supabase.rpc('my_notifications', { p_limit: 50 }),
      supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key',['support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar']),
    ]);
    if (p.error) throw p.error;
    if (destination.error) throw destination.error;
    if (overview.error) throw overview.error;
    if (history.error) throw history.error;
    if (alerts.error) throw alerts.error;
    if (support.error) throw support.error;
    setProfile((p.data ?? {}) as Record<string, any>);
    const dest = Array.isArray(destination.data) ? destination.data[0] : destination.data;
    setPayout((dest ?? {}) as Record<string, any>);
    const ov = Array.isArray(overview.data) ? overview.data[0] : overview.data;
    setPayoutOverview((ov ?? {}) as Record<string, any>);
    setPayoutHistory((history.data ?? []) as Record<string, any>[]);
    setNotifications((alerts.data ?? []) as Record<string, any>[]);
    setSupportSettings(Object.fromEntries((support.data ?? []).map((item:any)=>[item.setting_key,String(item.setting_value ?? '')])));
  }, []);

  useEffect(() => {
    void loadAccount().catch(e => setError(errorMessage(e)));
  }, [loadAccount]);

  async function uploadRiderImage(kind: 'civil_id_front_path' | 'civil_id_back_path' | 'profile_photo_path', camera: boolean) {
    setAccountBusy(true); setError('');
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error('Camera permission is required to take this photo.');
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) throw new Error('Photo library permission is required.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, quality: 0.82, base64: true };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      if (!asset.base64) throw new Error('The selected image could not be read. Please try again.');
      setPendingDocuments(p => ({ ...p, [kind]: { base64: asset.base64!, mimeType: asset.mimeType ?? 'image/jpeg' } }));
      setNotice('Image selected. Press Save to securely update your compliance documents.');
    } catch (e) { setError(errorMessage(e)); }
    finally { setAccountBusy(false); }
  }

  function chooseRiderImage(kind: 'civil_id_front_path' | 'civil_id_back_path' | 'profile_photo_path') {
    const label = kind === 'civil_id_front_path' ? 'Civil ID front' : kind === 'civil_id_back_path' ? 'Civil ID back' : 'Profile photo';
    showRiderAlert('Add ' + label, 'Take a new photo or choose an existing image.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Take photo', onPress: () => void uploadRiderImage(kind, true) },
      { text: 'Choose image', onPress: () => void uploadRiderImage(kind, false) },
    ]);
  }

  async function saveProfileDetails() {
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const {data:auth,error:authError}=await supabase.auth.getUser();
      if(authError||!auth.user)throw authError??new Error('Please sign in again.');
      const {error}=await supabase.from('rider_profiles').update({
        full_name:String(profile.full_name??'').trim(),
        civil_id_number:String(profile.civil_id_number??'').trim(),
        nationality:String(profile.nationality??'').trim(),
        whatsapp_mobile:String(profile.whatsapp_mobile??'').trim(),
        vehicle_type:profile.vehicle_type,
        vehicle_registration:String(profile.vehicle_registration??'').trim(),
      }).eq('user_id',auth.user.id);
      if(error)throw error;
      setNotice('Personal and vehicle details saved.');
      await loadAccount();
    } catch(e){setError(errorMessage(e));}
    finally{setAccountBusy(false);}
  }

  async function saveComplianceDocuments() {
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const {data:auth,error:authError}=await supabase.auth.getUser();
      if(authError||!auth.user)throw authError??new Error('Please sign in again.');
      const kinds = ['civil_id_front_path','civil_id_back_path','profile_photo_path'] as const;
      const updatedPaths: Partial<Record<typeof kinds[number], string>> = {};
      for (const kind of kinds) {
        const pending = pendingDocuments[kind];
        if (!pending) continue;
        const bytes = Uint8Array.from(atob(pending.base64), ch => ch.charCodeAt(0));
        const extension = pending.mimeType.includes('png') ? 'png' : 'jpg';
        // Reuse the existing object path when replacing a document. New documents
        // receive a stable per-user path, so retries overwrite instead of duplicating.
        const path = String(profile[kind] ?? '') || auth.user.id + '/' + kind.replace('_path','') + '.' + extension;
        const { error: uploadError } = await supabase.storage.from('rider-private-documents').upload(
          path, bytes, { contentType: pending.mimeType, upsert: true }
        );
        if (uploadError) throw uploadError;
        updatedPaths[kind] = path;
      }
      const profileUpdate: Record<string,string> = { ...updatedPaths };
      const civilIdNumber = String(profile.civil_id_number ?? '').trim();
      if (civilIdNumber) profileUpdate.civil_id_number = civilIdNumber;
      if (Object.keys(profileUpdate).length) {
        const { error: updateError } = await supabase.from('rider_profiles').update(profileUpdate).eq('user_id',auth.user.id);
        if (updateError) throw updateError;
      }
      const finalPaths = { ...profile, ...updatedPaths };
      const allDocumentsPresent = kinds.every(kind => Boolean(finalPaths[kind]));
      if (allDocumentsPresent && String(profile.civil_id_number ?? '').trim() && profile.verification_status !== 'approved') {
        const { error: submitError } = await supabase.rpc('rider_submit_verification');
        if (submitError) throw submitError;
      }
      setPendingDocuments({});
      setNotice('Compliance documents saved securely.');
      await loadAccount();
    } catch(e){setError(errorMessage(e));}
    finally{setAccountBusy(false);}
  }

  async function savePayoutDetails() {
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const method=payout.payout_method??payout.method??'WAMD';
      const holder=String(payout.payout_holder??payout.account_holder_name??'').trim();
      const account=String(payout.payout_account??payout.wamd_number??'').trim();
      const bank=String(payout.payout_bank??payout.bank_name??'').trim();
      const iban=String(payout.payout_iban??payout.iban??'').trim();
      if(!holder || (method==='WAMD' && !account) || (method==='IBAN' && (!bank || !iban))) {
        throw new Error(method==='WAMD' ? 'Enter the account holder name and WAMD number before saving.' : 'Enter the account holder name, bank name and IBAN before saving.');
      }
      const {error}=await supabase.rpc('rider_save_payout_destination',{
        p_method:method,
        p_account_holder_name:holder,
        p_wamd_number:method==='WAMD'?account:null,
        p_bank_name:method==='IBAN'?bank:null,
        p_iban:method==='IBAN'?iban:null,
      });
      if(error)throw error;
      setNotice('Payout account details saved. Changes remain subject to verification.');
      await loadAccount();
    } catch(e){setError(errorMessage(e));}
    finally{setAccountBusy(false);}
  }

  async function requestPayout() {
    const amount = Number(withdrawalAmount);
    if (!Number.isFinite(amount) || amount <= 0) { setError('Enter a valid withdrawal amount.'); return; }
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const { error: payoutError } = await supabase.rpc('rider_request_payout', { p_amount: amount });
      if (payoutError) throw payoutError;
      setWithdrawalAmount('');
      setNotice('Withdrawal request submitted.');
      await loadAccount();
    } catch (e) { setError(errorMessage(e)); }
    finally { setAccountBusy(false); }
  }

  async function markNotificationsRead(ids: string[] | null) {
    setAccountBusy(true);
    try {
      const { error: readError } = await supabase.rpc('mark_notifications_read', { p_ids: ids });
      if (readError) throw readError;
      const { data, error: listError } = await supabase.rpc('my_notifications', { p_limit: 50 });
      if (listError) throw listError;
      setNotifications((data ?? []) as Record<string, any>[]);
    } catch (e) { setError(errorMessage(e)); }
    finally { setAccountBusy(false); }
  }


  function showRiderAlert(title: string, message: string, buttons?: Parameters<typeof Alert.alert>[2]) {
    const localizedButtons = buttons?.map(button => button.text
      ? { ...button, text: localizeRiderCopy(button.text, language) }
      : button);
    Alert.alert(localizeRiderCopy(title, language), localizeRiderCopy(message, language), localizedButtons);
  }

  async function acceptTask(task: AvailableTask) {
    if (!riderApproved) {
      setError('Your Rider account must be approved before accepting deliveries.');
      return;
    }

    if (active) {
      setError('Complete your active task before accepting another.');
      return;
    }

    showRiderAlert(
      'Confirm task acceptance',
      'By accepting, you commit to completing this delivery or every delivery in the batch. You cannot cancel an accepted task yourself. Emergencies require RABTA platform review and approval. Do you agree?',
      [
        { text: 'Go back', style: 'cancel' },
        {
          text: 'I agree and accept',
          onPress: () => {
            void performAcceptance(task);
          },
        },
      ],
    );
  }

  async function performAcceptance(task: AvailableTask) {
    setBusy(true);
    setError('');
    setNotice('');

    try {
      let sequence: string[] | null = null;
      let firstOrderId = '';

      if (task.task_type === 'recovery') {
        if (!task.recovery_job_id) throw new Error('The recovery job ID is missing.');
      } else if (task.task_type === 'single') {
        if (!task.order_id) {
          throw new Error('The delivery order ID is missing.');
        }
        firstOrderId = task.order_id;
      } else {
        const batchStops = task.routeOrder ?? task.orders ?? [];

        if (!batchStops.length) {
          throw new Error('This batch has no delivery stops.');
        }

        if (
          batchStops.some(
            stop =>
              stop.delivery_lat == null ||
              stop.delivery_lng == null,
          )
        ) {
          throw new Error(
            'Every batch destination needs a map location before acceptance.',
          );
        }

        sequence = batchStops.map(stop => stop.order_id);
        firstOrderId = sequence[0];
      }

      if (task.task_type === 'recovery') {
        const { error: recoveryAcceptError } = await supabase.rpc('rider_accept_recovery_task', {
          p_recovery_job_id: task.recovery_job_id,
        });
        if (recoveryAcceptError) throw recoveryAcceptError;
        setNotice('Recovery task accepted. Contact the original Rider and meet at the shared map location.');
      } else {
        const { error: acceptError } = await supabase.rpc(
          'rider_accept_task',
          {
            p_order_id: firstOrderId,
            p_order_sequence: sequence,
          },
        );
        if (acceptError) throw acceptError;
        setNotice('Task accepted successfully.');
      }
      setTab('active');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function updateTask(action: 'pickup' | 'start_delivery') {
    if (!active) return;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const { error: updateError } = await supabase.rpc(
        'rider_task_action',
        {
          p_task_id: active.id,
          p_action: action,
          p_reason: '',
        },
      );

      if (updateError) throw updateError;

      setNotice('Task updated successfully.');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }


  async function openNavigation(address?: string | null, lat?: number | null, lng?: number | null) {
    const destination = lat != null && lng != null
      ? `${lat},${lng}`
      : String(address ?? '').trim();
    if (!destination) {
      setError('Address unavailable');
      return;
    }
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
    try { await Linking.openURL(url); } catch { setError('Could not open navigation on this device.'); }
  }

  async function openPhoneOrWhatsApp(mobile: string, channel: 'call' | 'whatsapp', orderId?: string) {
    const number = String(mobile ?? '').trim();
    if (!number) {
      setError('Contact number unavailable');
      return;
    }
    if (orderId) {
      const { error: logError } = await supabase.rpc('rider_log_contact', {
        p_order_id: orderId, p_channel: channel, p_lat: null, p_lng: null,
      });
      if (logError) setError(logError.message);
    }
    const digits = number.replace(/\D/g, '');
    const whatsappNumber = digits.startsWith('965') ? digits : `965${digits}`;
    const url = channel === 'call' ? `tel:${number}` : `https://wa.me/${whatsappNumber}`;
    try { await Linking.openURL(url); } catch { setError(channel === 'call' ? 'Could not start a phone call.' : 'Could not open WhatsApp on this device.'); }
  }

  function contactCustomerCare(orderNumber?: string, locationUrl?: string) {
    const message = `Hello RABTA Customer Care, I need help with ${orderNumber ? `order ${orderNumber}` : 'my delivery task'}.${locationUrl ? ` My current location: ${locationUrl}` : ''}`;
    const supportNumber = String(supportSettings.support_whatsapp ?? '').replace(/\D/g, '');
    if (supportNumber) {
      const whatsappNumber = supportNumber.startsWith('965') ? supportNumber : `965${supportNumber}`;
      void Linking.openURL(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`).catch(() => setError('Could not open WhatsApp on this device.'));
    } else if (supportSettings.support_email) {
      void Linking.openURL(`mailto:${supportSettings.support_email}?subject=${encodeURIComponent('RABTA delivery support')}&body=${encodeURIComponent(message)}`).catch(() => setError('Could not open your email app.'));
    } else {
      setTab('help');
    }
  }

  async function confirmRecoveryHandover() {
    const jobId = String(recoveryDetails?.recovery_job_id ?? '');
    if (!jobId) return;
    setBusy(true);
    setError('');
    try {
      const { data, error: handoverError } = await supabase.rpc('rider_confirm_recovery_handover', {
        p_recovery_job_id: jobId,
      });
      if (handoverError) throw handoverError;
      setNotice(data?.status === 'handed_over'
        ? 'Both Riders confirmed. Handover is complete; the original task is closed.'
        : 'Your handover confirmation is recorded. Waiting for the other Rider to confirm.');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function reportEmergency(stop: TaskStop, stage: 'pre_arrival' | 'post_pickup') {
    if (!active) return;
    const reasons = ['Vehicle breakdown', 'Accident', 'Other emergency'];
    showRiderAlert(
      stage === 'pre_arrival' ? t('Emergency before reaching the vendor','حالة طارئة قبل الوصول إلى المتجر') : t('Emergency after collecting the order','حالة طارئة بعد استلام الطلب'),
      t('Choose the emergency reason. RABTA will receive your current location link and pause the task for Customer Care.','اختر سبب الحالة الطارئة. ستتلقى ربط رابط موقعك الحالي وستوقف المهمة لمراجعة خدمة العملاء.'),
      [
        ...reasons.map(reason => ({
          text: reason,
          onPress: () => {
            void (async () => {
              setBusy(true);
              setError('');
              try {
                const fix = await captureVerifiedLocation();
                const { data, error: requestError } = await supabase.rpc('rider_request_emergency_support', {
                  p_task_id: active.id,
                  p_order_id: stop.order_id,
                  p_stage: stage,
                  p_reason: reason,
                  ...fix,
                });
                if (requestError) throw requestError;
                setNotice(t('Emergency sent to Customer Care. Your task is paused. Reference: ','تم إرسال الحالة الطارئة إلى خدمة العملاء. تم إيقاف المهمة مؤقتًا. المرجع: ') + String(data?.case_number ?? 'submitted'));
                contactCustomerCare(stop.order?.order_number, String(data?.location_url ?? ''));
                await refresh();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            })();
          },
        })),
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  function renderAvailable(task: AvailableTask) {
    const batch = task.task_type === 'batch';
    const recovery = task.task_type === 'recovery';
    const taskStops = task.routeOrder ?? task.orders ?? [];
    // Rider earning comes only from the server-calculated rider_pay; never fall back to the vendor's delivery charge.
    const stopPays: number[] = taskStops.map(stop => (stop.rider_pay == null ? NaN : Number(stop.rider_pay)));
    const pay: number = batch
      ? (stopPays.length > 0 && stopPays.every(p => Number.isFinite(p)) ? Math.round(stopPays.reduce((a, b) => a + b, 0) * 1000) / 1000 : 0)
      : (task.rider_pay == null ? 0 : Number(task.rider_pay));
    const distance = Number(task.roadKm ?? task.distance_km ?? taskStops.reduce((sum, stop) => sum + Number(stop.distance_km ?? 0), 0));
    const eta = Number(task.roadMinutes ?? task.eta_minutes ?? taskStops.reduce((sum, stop) => sum + Number(stop.eta_minutes ?? 0), 0));
    const hasPickupPin = task.pickup_lat != null && task.pickup_lng != null;

    const orderCount = batch ? taskStops.length : 1;
    const whenLabel = task.schedule_type === 'scheduled' ? `Scheduled · ${task.scheduled_date ?? ''}` : task.schedule_type === 'same_day' ? 'Same day' : 'Instant';
    const windowLabel = task.window_start ? ` · ${String(task.window_start).slice(0, 5)}–${String(task.window_end ?? '').slice(0, 5)}` : '';
    return (
      <View key={task.task_key} style={styles.jobCard}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{task.vendor_name || 'RABTA vendor'}</Text>
            <Text style={styles.refText}>{batch ? (task.batch_number ?? '') : refLabel(task.order_number, task.vendor_order_number)}</Text>
          </View>
          <Text style={[styles.chip, (batch || recovery) && styles.chipAccent]}>{recovery ? 'Recovery' : batch ? 'Bulk' : 'Single'}</Text>
        </View>
        {batch ? (
          <View style={styles.refList}>
            {taskStops.map((stop, index) => (
              <Text key={stop.order_id} style={styles.muted}>{index + 1}. {stop.vendor_order_number || stop.order_number}</Text>
            ))}
          </View>
        ) : null}
        <View style={styles.payRow}>
          <View>
            <Text style={styles.fieldLabel}>YOUR EARNINGS</Text>
            <Text style={styles.payAmount}>{pay > 0 ? pay.toFixed(3) : 'Price pending'}{pay > 0 ? <Text style={styles.payUnit}> KWD</Text> : null}</Text>
          </View>
        </View>
        <View style={styles.statRow}>
          <View style={styles.stat}><Text style={styles.statValue}>{distance > 0 ? `${distance.toFixed(1)} km` : '—'}</Text><Text style={styles.statLabel}>Distance</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>{eta > 0 ? `${Math.round(eta)} min` : '—'}</Text><Text style={styles.statLabel}>ETA</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>{orderCount}</Text><Text style={styles.statLabel}>Orders</Text></View>
        </View>
        <Text style={styles.muted}>{whenLabel}{windowLabel}</Text>
        <Text style={styles.address}>{task.pickup_address || 'Vendor location'}</Text>
        {recovery ? <Text style={styles.notice}>Collect the package from the original Rider at the map pin. The original Rider's contact details appear after acceptance.</Text> : null}
        {hasPickupPin ? (
          <RabtaMap height={150} points={[
            { lat: task.pickup_lat, lng: task.pickup_lng, label: task.vendor_name || localizeRiderCopy('Vendor pickup', language), color: '#16834a' },
          ]} />
        ) : (
          <View style={styles.stopCard}><Text style={styles.muted}>Pickup map unavailable</Text></View>
        )}
        {!riderApproved ? <Text style={styles.notice}>Approved riders can accept jobs. You can browse in the meantime.</Text> : null}
        <Button
          label={busy ? 'Please wait...' : recovery ? 'Accept recovery task' : 'Accept order'}
          disabled={busy || !riderApproved || !!active}
          onPress={() => void acceptTask(task)}
        />
      </View>
    );
  }

  function renderTaskProgress(phase: 'pickup' | 'delivery', done: number, total: number) {
    const ref = stops.length > 1 ? `Bulk · ${stops.length} orders` : refLabel(stops[0]?.order?.order_number, stops[0]?.order?.vendor_order_number);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return (
      <View style={styles.progressBlock}>
        <View style={styles.cardHeader}>
          <Text style={styles.refText}>{ref}</Text>
          <Text style={styles.chipBlue}>IN PROGRESS</Text>
        </View>
        <View style={styles.stepRow}>
          <Text style={[styles.stepLabel, phase === 'pickup' && styles.stepLabelOn]}>1 · Pickup stage</Text>
          <Text style={[styles.stepLabel, phase === 'delivery' && styles.stepLabelOn]}>2 · Delivery stage</Text>
        </View>
        <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${pct}%` }]} /></View>
      </View>
    );
  }

  function renderActive() {
    if (!active) {
      return (
        <View style={styles.card}>
          <Text style={styles.heading}>No active delivery</Text>
          <Text style={styles.muted}>Accepted deliveries will appear here.</Text>
        </View>
      );
    }

    const pickupResolved = ['picked_up', 'delivered', 'failed', 'returned', 'skipped'];
    const pickupPhaseDone = stops.length > 0 && stops.every(stop => pickupResolved.includes(stop.stop_status));
    const deliveryStops = stops.filter(stop => ['picked_up', 'delivered', 'failed', 'returned'].includes(stop.stop_status));
    const safeIndex = Math.min(activeStopIndex, Math.max(0, deliveryStops.length - 1));
    const currentStop = deliveryStops[safeIndex];
    const currentStatus = String(currentStop?.stop_status ?? '');
    const deliveryResolved = ['delivered', 'failed', 'returned'].includes(currentStatus);
    const customerContact = currentStop ? customerContacts[currentStop.order_id] : undefined;
    const vendorPhone = String(vendorDetails.vendor_phone ?? vendorDetails.vendor_whatsapp ?? '');
    const vendorName = String(vendorDetails.vendor_name ?? 'Vendor details');
    const pickupAddress = String(vendorDetails.pickup_address ?? '');
    const hasPickupPin = vendorDetails.pickup_lat != null && vendorDetails.pickup_lng != null;
    const recoveryHandoverPending = recoveryDetails?.role === 'replacement' && recoveryDetails.status !== 'handed_over';

    if (active.status === 'review_required') {
      const vendorClosedIssue = Object.values(vendorReturnIssues).find(issue => issue.status !== 'none');
      if (vendorClosedIssue) {
        return (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Vendor closed during return</Text>
            <Text style={styles.notice}>{String(vendorClosedIssue.instruction ?? 'Your report reached Customer Care. Wait for further instructions before proceeding.')}</Text>
            <Text style={styles.muted}>Instruction status: {String(vendorClosedIssue.status ?? 'pending').replace(/_/g,' ')}</Text>
            <Button label="Contact Customer Care" onPress={() => contactCustomerCare()} />
          </View>
        );
      }
      if (recoveryDetails?.role === 'original') {
        return (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Replacement Rider handover</Text>
            <Text style={styles.notice}>Your task is paused. Meet the replacement Rider at the shared location and confirm the physical handover together.</Text>
            <Text style={styles.address}>{String(recoveryDetails.pickup_address ?? 'Shared handover location')}</Text>
            <Text style={styles.muted}>Your share after successful delivery: {Number(recoveryDetails.original_rider_share ?? 0).toFixed(3)} KWD</Text>
            {recoveryDetails.replacement_rider_name ? <Text style={styles.muted}>Replacement Rider: {String(recoveryDetails.replacement_rider_name)}</Text> : <Text style={styles.muted}>Waiting for an eligible replacement Rider to accept.</Text>}
            {recoveryDetails.replacement_rider_phone ? <View style={styles.stopActions}>
              <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(String(recoveryDetails.replacement_rider_phone),'call')}><Text style={styles.smallButtonText}>Call replacement Rider</Text></Pressable>
              <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(String(recoveryDetails.replacement_rider_phone),'whatsapp')}><Text style={styles.smallButtonText}>WhatsApp replacement Rider</Text></Pressable>
            </View> : null}
            <RabtaMap height={190} points={recoveryDetails.pickup_lat != null && recoveryDetails.pickup_lng != null ? [{lat:Number(recoveryDetails.pickup_lat),lng:Number(recoveryDetails.pickup_lng),label:'Handover location'}] : []}/>
            <Text style={styles.muted}>Your confirmation: {recoveryDetails.original_handover_confirmed ? 'Confirmed' : 'Waiting'}</Text>
            <Button label={recoveryDetails.original_handover_confirmed ? 'Handover confirmation recorded' : 'Confirm physical handover'} disabled={busy || recoveryDetails.original_handover_confirmed || recoveryDetails.status !== 'assigned'} onPress={() => void confirmRecoveryHandover()}/>
            <Button label="Contact Customer Care" onPress={() => contactCustomerCare()} />
          </View>
        );
      }
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Task under RABTA review</Text>
          <Text style={styles.notice}>This task is paused while RABTA reviews the reported issue.</Text>
          <Button label="Contact Customer Care" onPress={() => contactCustomerCare()} />
        </View>
      );
    }

    if (active.status === 'accepted' || !pickupPhaseDone) {
      return (
        <View style={styles.card}>
          {active.delivery_deadline_at ? <Text style={styles.notice}>{t('Updated delivery deadline: ','الموعد النهائي المحدّث للتوصيل: ')}{new Date(active.delivery_deadline_at).toLocaleString()}</Text> : null}
          {renderTaskProgress('pickup', stops.filter(stop => pickupResolved.includes(stop.stop_status)).length, stops.length)}
          <Text style={styles.fieldLabel}>VENDOR DETAILS</Text>
          <Text style={styles.cardTitle}>{vendorName}</Text>
          {!!vendorDetails.vendor_number && <Text style={styles.muted}>{String(vendorDetails.vendor_number)}</Text>}
          {!!pickupAddress && <Text style={styles.address}>{pickupAddress}</Text>}
          {!!vendorDetails.pickup_instructions && <Text style={styles.muted}>{String(vendorDetails.pickup_instructions)}</Text>}
          <View style={styles.stopActions}>
            {vendorPhone ? (
              <>
                <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(vendorPhone, 'call')}>
                  <Text style={styles.smallButtonText}>{recoveryDetails?.role === 'replacement' ? 'Call original Rider' : 'Call vendor'}</Text>
                </Pressable>
                <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(vendorPhone, 'whatsapp')}>
                  <Text style={styles.smallButtonText}>{recoveryDetails?.role === 'replacement' ? 'WhatsApp original Rider' : 'WhatsApp vendor'}</Text>
                </Pressable>
              </>
            ) : <Text style={styles.muted}>Vendor contact unavailable</Text>}
            <Pressable style={styles.smallButton} onPress={() => void openNavigation(pickupAddress, vendorDetails.pickup_lat, vendorDetails.pickup_lng)}>
              <Text style={styles.smallButtonText}>↗ Navigate to pickup</Text>
            </Pressable>
          </View>
          {stops.some(stop => stop.stop_status === 'pending') ? (
            <Pressable style={[styles.smallButton, busy && styles.disabled]} disabled={busy} onPress={() => {
              const pendingStop = stops.find(stop => stop.stop_status === 'pending');
              if (pendingStop) void reportEmergency(pendingStop, 'pre_arrival');
            }}>
              <Text style={styles.smallButtonText}>{t('Emergency before reaching vendor / Request assistance','حالة طارئة قبل الوصول إلى المتجر / طلب المساعدة')}</Text>
            </Pressable>
          ) : null}
          {stops.some(stop => stop.stop_status === 'picked_up') ? (
            <Pressable style={[styles.smallButton, busy && styles.disabled]} disabled={busy} onPress={() => {
              const pickedUpStop = stops.find(stop => stop.stop_status === 'picked_up');
              if (pickedUpStop) void reportEmergency(pickedUpStop, 'post_pickup');
            }}>
              <Text style={styles.smallButtonText}>{t('Emergency after pickup / Request assistance','حالة طارئة بعد الاستلام / طلب المساعدة')}</Text>
            </Pressable>
          ) : null}
          {recoveryDetails?.role === 'replacement' ? (
            <View style={styles.stopCard}>
              <Text style={styles.stopTitle}>Recovery handover</Text>
              <Text style={styles.muted}>Contact {String(recoveryDetails.original_rider_name ?? 'the original Rider')} and meet at the map pin. Both Riders must confirm before pickup.</Text>
              <Text style={styles.muted}>Your recovery earning: {Number(recoveryDetails.replacement_rider_share ?? 0).toFixed(3)} KWD</Text>
              <Text style={styles.muted}>Your confirmation: {recoveryDetails.replacement_handover_confirmed ? 'Confirmed' : 'Waiting'}</Text>
              <Button label={recoveryDetails.replacement_handover_confirmed ? 'Handover confirmation recorded' : 'Confirm physical handover'} disabled={busy || recoveryDetails.replacement_handover_confirmed || recoveryDetails.status !== 'assigned'} onPress={() => void confirmRecoveryHandover()}/>
            </View>
          ) : null}
          <View style={[styles.cardHeader, { marginTop: 18, marginBottom: 4 }]}>
            <Text style={styles.cardTitle}>Packages to collect</Text>
            <Text style={styles.tag}>{stops.filter(stop => pickupResolved.includes(stop.stop_status)).length} / {stops.length}</Text>
          </View>
          {stops.map((stop, index) => {
            const status = String(stop.stop_status ?? 'pending');
            const done = pickupResolved.includes(status);
            return (
              <View key={stop.order_id} style={styles.stopCard}>
                <Text style={styles.stopTitle}>{index + 1}. {refLabel(stop.order?.order_number, stop.order?.vendor_order_number) || 'Order'}</Text>
                <Text style={styles.muted}>{done ? (status === 'skipped' ? 'Reported / skipped' : 'Pickup confirmed') : 'Awaiting vendor handover'}</Text>
                {status === 'pending' ? (
                  <View style={styles.stopActions}>
                    <Pressable style={[styles.smallButton, (busy || recoveryHandoverPending) && styles.disabled]} disabled={busy || recoveryHandoverPending} onPress={() => pickupStop(stop)}>
                      <Text style={styles.smallButtonText}>{recoveryHandoverPending ? 'Confirm handover before pickup' : 'Pick up'}</Text>
                    </Pressable>
                    {recoveryDetails?.role !== 'replacement' ? (
                      <Pressable style={[styles.smallButton, styles.skipButton, busy && styles.disabled]} disabled={busy} onPress={() => skipStop(stop)}>
                        <Text style={styles.smallButtonText}>Skip / report issue</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
          <Text style={styles.muted}>Customer names, phone numbers and delivery addresses remain hidden until the entire pickup stage is resolved.</Text>
        </View>
      );
    }

    if (!deliveryStops.length) {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Pickup stage resolved</Text>
          <Text style={styles.muted}>No packages remain for delivery.</Text>
          <Button label="Contact Customer Care" onPress={() => contactCustomerCare()} />
        </View>
      );
    }

    return (
      <View style={styles.card}>
        {active.delivery_deadline_at ? <Text style={styles.notice}>Updated delivery deadline: {new Date(active.delivery_deadline_at).toLocaleString()}</Text> : null}
        {renderTaskProgress('delivery', deliveryStops.filter(stop => ['delivered', 'failed', 'returned'].includes(stop.stop_status)).length, deliveryStops.length)}
        {deliveryStops.some(stop => stop.stop_status === 'picked_up') ? (
          <Pressable style={[styles.smallButton, busy && styles.disabled]} disabled={busy} onPress={() => {
            const pickedUpStop = currentStop?.stop_status === 'picked_up'
              ? currentStop
              : deliveryStops.find(stop => stop.stop_status === 'picked_up');
            if (pickedUpStop) void reportEmergency(pickedUpStop, 'post_pickup');
          }}>
            <Text style={styles.smallButtonText}>{t('Emergency after pickup / Request assistance','حالة طارئة بعد الاستلام / طلب المساعدة')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>CUSTOMER DELIVERY</Text>
            <Text style={styles.cardTitle}>Order {refLabel(currentStop?.order?.order_number, currentStop?.order?.vendor_order_number)}</Text>
            <Text style={styles.muted}>Delivery {safeIndex + 1} of {deliveryStops.length}</Text>
          </View>
          <Text style={styles.tag}>{currentStatus.replace(/_/g, ' ')}</Text>
        </View>
        {active.status === 'picked_up' ? (
          <View style={styles.stopCard}>
            <Text style={styles.muted}>All pickup decisions are recorded. Start the delivery route when you are ready.</Text>
            <Button label="Start deliveries" disabled={busy} onPress={() => void updateTask('start_delivery')} />
          </View>
        ) : null}
        {currentStop ? (
          <View
            style={styles.stopCard}
            onTouchStart={event => { deliveryTouchStartX.current = event.nativeEvent.pageX; }}
            onTouchEnd={event => {
              const startX = deliveryTouchStartX.current;
              deliveryTouchStartX.current = null;
              if (startX == null) return;
              const delta = event.nativeEvent.pageX - startX;
              if (Math.abs(delta) < 55) return;
              const forward = isRTL ? delta > 0 : delta < 0;
              if (forward) {
                if (deliveryResolved && safeIndex < deliveryStops.length - 1) setActiveStopIndex(safeIndex + 1);
              } else if (safeIndex > 0) {
                setActiveStopIndex(safeIndex - 1);
              }
            }}
          >
            <Text style={styles.stopTitle}>{currentStop.order?.customer_name || 'Customer details'}</Text>
            {!!customerContact?.mobile && <Text style={styles.muted}>{customerContact.mobile}</Text>}
            <Text style={styles.address}>{currentStop.order?.delivery_address || 'Address unavailable'}</Text>
            <View style={styles.stopActions}>
              {!!customerContact?.mobile ? (
                <>
                  <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(customerContact.mobile, 'call', currentStop.order_id)}>
                    <Text style={styles.smallButtonText}>Call customer</Text>
                  </Pressable>
                  <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(customerContact.mobile, 'whatsapp', currentStop.order_id)}>
                    <Text style={styles.smallButtonText}>WhatsApp customer</Text>
                  </Pressable>
                </>
              ) : <Text style={styles.muted}>Customer contact unavailable</Text>}
              <Pressable style={styles.smallButton} onPress={() => void openNavigation(currentStop.order?.delivery_address)}>
                <Text style={styles.smallButtonText}>↗ Navigate to customer</Text>
              </Pressable>
            </View>
            {currentStatus === 'picked_up' ? (
              <>
                <Button label="Drop off" disabled={busy || deliveryChangeStates[currentStop.order_id]?.status === 'return_authorized' || deliveryChangeStates[currentStop.order_id]?.return_status === 'authorized'} onPress={() => completeStop(currentStop)} />
                <Pressable style={[styles.smallButton, busy && styles.disabled]} disabled={busy} onPress={() => {
                  setAddressChangeOpenFor(addressChangeOpenFor === currentStop.order_id ? null : currentStop.order_id);
                  setAddressChangeAddress(''); setAddressChangeLat(null); setAddressChangeLng(null);
                }}><Text style={styles.smallButtonText}>Request address change</Text></Pressable>
                <Pressable style={[styles.smallButton, busy && styles.disabled]} disabled={busy} onPress={() => showRiderAlert(
                  'Request return to vendor',
                  'Choose the reason. Non-response, unavailability, and an incorrect contact number require both a phone call and WhatsApp attempt within the last 30 minutes.',
                  [
                    { text: 'Customer not answering', onPress: () => void requestReturn(currentStop, 'customer_not_answering') },
                    { text: 'Customer unavailable', onPress: () => void requestReturn(currentStop, 'customer_unavailable') },
                    { text: 'Incorrect customer mobile / WhatsApp number', onPress: () => void requestReturn(currentStop, 'customer_wrong_contact_number') },
                    { text: 'Customer requested return', onPress: () => void requestReturn(currentStop, 'customer_requested_return') },
                    { text: 'Customer refused delivery', onPress: () => void requestReturn(currentStop, 'customer_refused_delivery') },
                    { text: 'Unsafe delivery location', onPress: () => void requestReturn(currentStop, 'unsafe_delivery_location') },
                    { text: 'Other', onPress: () => void requestReturn(currentStop, 'other') },
                    { text: 'Cancel', style: 'cancel' },
                  ],
                )}><Text style={styles.smallButtonText}>Request return to vendor</Text></Pressable>
              </>
            ) : (
              <Text style={styles.success}>{currentStatus.replace(/_/g, ' ')}</Text>
            )}
            {(deliveryChangeStates[currentStop.order_id]?.status === 'return_authorized' || deliveryChangeStates[currentStop.order_id]?.return_status === 'authorized') ? (
              <View style={styles.stopCard}>
                <Text style={styles.notice}>Customer Care has authorized a return. Return this package to the vendor location.</Text>
                <Button label="Confirm return at vendor" disabled={busy} onPress={() => void performVerifiedStopAction(currentStop, 'return', 'Customer Care authorized return')} />
                <Pressable style={[styles.smallButton, busy && styles.disabled]} disabled={busy} onPress={() => void reportVendorClosedReturn(currentStop)}>
                  <Text style={styles.smallButtonText}>Vendor closed – request Customer Care instructions</Text>
                </Pressable>
              </View>
            ) : null}
            {['instructions_sent','acknowledged'].includes(String(vendorReturnIssues[currentStop.order_id]?.status ?? '')) ? (
              <View style={styles.stopCard}>
                <Text style={styles.stopTitle}>Customer Care instructions</Text>
                <Text style={styles.notice}>{String(vendorReturnIssues[currentStop.order_id]?.instruction ?? '')}</Text>
                {vendorReturnIssues[currentStop.order_id]?.status === 'instructions_sent' ? <Button label="I have read these instructions" disabled={busy} onPress={() => void acknowledgeVendorClosedInstructions(currentStop)} /> : <Text style={styles.muted}>Instructions acknowledged.</Text>}
              </View>
            ) : null}
            {addressChangeOpenFor === currentStop.order_id ? (
              <View style={styles.stopCard}>
                <Text style={styles.stopTitle}>New customer delivery address</Text>
                <NativeTextInput value={addressChangeAddress} onChangeText={setAddressChangeAddress} placeholder="Enter the updated address" placeholderTextColor="#8A958E" style={styles.accountInput}/>
                <Text style={styles.muted}>Pin the new address on the map. Customer Care approval is required before the rider can continue.</Text>
                <RabtaMap selectable height={210} points={addressChangeLat != null && addressChangeLng != null ? [{lat:addressChangeLat,lng:addressChangeLng,label:'Proposed customer address'}] : []} onSelect={(lat,lng)=>{setAddressChangeLat(lat);setAddressChangeLng(lng);}}/>
                {addressChangeLat != null && addressChangeLng != null ? <Text style={styles.muted}>Pinned: {addressChangeLat.toFixed(6)}, {addressChangeLng.toFixed(6)}</Text> : null}
                <Button label="Submit address change for review" disabled={busy || !addressChangeAddress.trim() || addressChangeLat == null || addressChangeLng == null} onPress={() => void submitAddressChange(currentStop)}/>
                <Pressable style={styles.smallButton} onPress={() => setAddressChangeOpenFor(null)}><Text style={styles.smallButtonText}>Cancel</Text></Pressable>
              </View>
            ) : null}
            {!deliveryResolved ? (
              <Pressable style={[styles.smallButton, styles.skipButton, busy && styles.disabled]} disabled={busy} onPress={() => void reportEmergency(currentStop, 'post_pickup')}>
                <Text style={styles.smallButtonText}>Report issue / request assistance</Text>
              </Pressable>
            ) : <Text style={styles.muted}>This delivery has been resolved. Move to the next order.</Text>}
            <Button label="Contact Customer Care" onPress={() => contactCustomerCare(currentStop.order?.order_number)} />
          </View>
        ) : null}
        {deliveryStops.length > 1 ? (
          <View style={styles.stopActions}>
            <Pressable style={[styles.smallButton, safeIndex === 0 && styles.disabled]} disabled={safeIndex === 0} onPress={() => setActiveStopIndex(Math.max(0, safeIndex - 1))}>
              <Text style={styles.smallButtonText}>← Previous</Text>
            </Pressable>
            <Text style={styles.muted}>{safeIndex + 1} / {deliveryStops.length}</Text>
            <Pressable style={[styles.smallButton, (!deliveryResolved || safeIndex >= deliveryStops.length - 1) && styles.disabled]} disabled={!deliveryResolved || safeIndex >= deliveryStops.length - 1} onPress={() => setActiveStopIndex(Math.min(deliveryStops.length - 1, safeIndex + 1))}>
              <Text style={styles.smallButtonText}>Next →</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  async function captureVerifiedLocation() {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      throw new Error('Location permission is required to confirm pickup or delivery. You can request Customer Care assistance if permission cannot be granted.');
    }
    const enabled = await Location.hasServicesEnabledAsync();
    if (!enabled) throw new Error('Turn on device location services, then try again or request Customer Care assistance.');
    const fix = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
      mayShowUserSettingsDialog: true,
    });
    const mocked = (fix as Location.LocationObject & { mocked?: boolean }).mocked;
    if (mocked) throw new Error('The device reported a simulated GPS location. Please use a genuine location fix or request Customer Care assistance.');
    const accuracy = fix.coords.accuracy;
    if (accuracy == null || !Number.isFinite(accuracy) || accuracy <= 0) {
      throw new Error('GPS accuracy could not be verified. Try again or request Customer Care assistance.');
    }
    return {
      p_lat: fix.coords.latitude,
      p_lng: fix.coords.longitude,
      p_accuracy_m: accuracy,
      p_captured_at: new Date(fix.timestamp).toISOString(),
    };
  }

  async function requestLocationCare(stop: TaskStop, action: 'pickup' | 'skip' | 'deliver' | 'return', reason: string, fix?: { p_lat: number; p_lng: number; p_accuracy_m: number; p_captured_at: string } | null) {
    if (!active) return;
    setBusy(true);
    setError('');
    try {
      const { data, error: careError } = await supabase.rpc('rider_request_location_exception', {
        p_task_id: active.id,
        p_order_id: stop.order_id,
        p_action: action,
        p_reason: reason,
        p_lat: fix?.p_lat ?? null,
        p_lng: fix?.p_lng ?? null,
        p_accuracy_m: fix?.p_accuracy_m ?? null,
      });
      if (careError) throw careError;
      setNotice('Customer Care request submitted. Reference: ' + String(data?.case_number ?? 'submitted'));
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function performVerifiedStopAction(stop: TaskStop, action: 'pickup' | 'skip' | 'deliver' | 'return', reason?: string) {
    if (!active) return;
    setBusy(true);
    setError('');
    setNotice('');
    let fix: { p_lat: number; p_lng: number; p_accuracy_m: number; p_captured_at: string } | null = null;
    try {
      fix = await captureVerifiedLocation();
      const { error: actionError } = await supabase.rpc('rider_verified_stop_action', {
        p_task_id: active.id,
        p_order_id: stop.order_id,
        p_action: action,
        ...fix,
        p_reason: reason ?? null,
      });
      if (actionError) throw actionError;
      setNotice(action === 'pickup' ? 'Package pickup confirmed.' : action === 'deliver' ? 'Delivery completion recorded.' : action === 'return' ? 'Return recorded at the vendor.' : 'Vendor dispute sent to Customer Care. Your task is paused until a decision is made.');
      await refresh();
    } catch (e) {
      const message = errorMessage(e);
      try {
        const { data: exceptionState, error: exceptionError } = await supabase.rpc('rider_location_exception_status', {
          p_task_id: active.id,
          p_order_id: stop.order_id,
          p_action: action,
        });
        if (!exceptionError && exceptionState?.status === 'authorized') {
          const { error: authorizedActionError } = await supabase.rpc('rider_verified_stop_action', {
            p_task_id: active.id,
            p_order_id: stop.order_id,
            p_action: action,
            p_lat: null,
            p_lng: null,
            p_accuracy_m: null,
            p_captured_at: null,
            p_reason: reason ?? message,
          });
          if (authorizedActionError) throw authorizedActionError;
          setNotice('Customer Care authorized this one-time action. The decision has been recorded.');
          await refresh();
          return;
        }
      } catch (exceptionActionError) {
        setError(errorMessage(exceptionActionError));
        return;
      }
      showRiderAlert(
        'Location verification failed',
        message,
        [
          { text: 'Request Customer Care', onPress: () => void requestLocationCare(stop, action, message, fix) },
          { text: 'Try again', onPress: () => void performVerifiedStopAction(stop, action, reason) },
          { text: 'Cancel', style: 'cancel' },
        ],
      );
    } finally {
      setBusy(false);
    }
  }

  async function requestReturn(stop: TaskStop, reason: 'customer_unavailable' | 'customer_not_answering' | 'customer_wrong_contact_number' | 'customer_requested_return' | 'customer_refused_delivery' | 'unsafe_delivery_location' | 'other') {
    if (!active) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: requestError } = await supabase.rpc('rider_request_return', {
        p_task_id: active.id,
        p_order_id: stop.order_id,
        p_reason: reason,
      });
      if (requestError) throw requestError;
      setNotice('Return request sent to Customer Care. Reference: ' + String(data?.case_number ?? 'submitted'));
      await refresh();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  async function reportVendorClosedReturn(stop: TaskStop) {
    if (!active) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const fix = await captureVerifiedLocation();
      const { data, error: requestError } = await supabase.rpc('rider_report_vendor_closed_on_return', {
        p_task_id: active.id,
        p_order_id: stop.order_id,
        ...fix,
      });
      if (requestError) throw requestError;
      setNotice('Vendor-closed return sent to Customer Care. Reference: ' + String(data?.case_number ?? 'submitted'));
      contactCustomerCare(stop.order?.order_number, String(data?.location_url ?? ''));
      await refresh();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  async function acknowledgeVendorClosedInstructions(stop: TaskStop) {
    if (!active) return;
    setBusy(true); setError('');
    try {
      const { error: ackError } = await supabase.rpc('rider_ack_vendor_closed_return', {
        p_task_id: active.id, p_order_id: stop.order_id,
      });
      if (ackError) throw ackError;
      setNotice('Customer Care instructions acknowledged.');
      await refresh();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  async function submitAddressChange(stop: TaskStop) {
    if (!active) return;
    if (!addressChangeAddress.trim() || addressChangeLat == null || addressChangeLng == null) {
      setError('Enter the new customer address and pin its exact location on the map.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: requestError } = await supabase.rpc('rider_request_address_change', {
        p_task_id: active.id, p_order_id: stop.order_id, p_proposed_address: addressChangeAddress.trim(),
        p_proposed_lat: addressChangeLat, p_proposed_lng: addressChangeLng,
      });
      if (requestError) throw requestError;
      setAddressChangeOpenFor(null);
      setNotice('Address change request sent to Customer Care. Distance: ' + Math.round(Number(data?.distance_m ?? 0)) + ' m. Approval level: ' + String(data?.approval_level ?? 'Customer Care') + '. Reference: ' + String(data?.case_number ?? 'submitted'));
      await refresh();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  async function pickupStop(stop: TaskStop) {
    if (!active) return;
    showRiderAlert(
      'Confirm package pickup',
      `Have you collected ${stop.order?.order_number ?? 'this package'} from the vendor?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm pickup', onPress: () => void performVerifiedStopAction(stop, 'pickup') },
      ],
    );
  }

  async function skipStop(stop: TaskStop) {
    if (!active) return;
    const reasons = [
      'Customer already picked up order',
      'Item unavailable',
      'Vendor does not want to prepare order',
    ];
    showRiderAlert(
      'Report a vendor-stage dispute',
      'This pauses the task and sends the report to Customer Care. The order is not skipped until Customer Care decides.',
      [
        ...reasons.map(reason => ({
          text: reason,
          onPress: () => void performVerifiedStopAction(stop, 'skip', reason),
        })),
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  async function completeStop(stop: TaskStop) {
    if (!active) return;
    showRiderAlert(
      'Confirm delivery',
      `Have you successfully delivered ${stop.order?.order_number ?? 'this package'} to the customer?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Mark delivered', onPress: () => void performVerifiedStopAction(stop, 'deliver', 'Delivered successfully') },
      ],
    );
  }

  function renderHistoryEventDetails(event: RiderTaskEvent) {
    if (!event.event_note) return null;
    let parsed: Record<string, any> | null = null;
    try {
      const value = JSON.parse(event.event_note);
      if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value;
    } catch { /* Older task events store plain-text notes. */ }
    if (!parsed) return <Text style={styles.muted}>{event.event_note}</Text>;

    const labels: Record<string, string> = {
      reason: 'Reason', stage: 'Stage', decision: 'Customer Care decision',
      review_note: 'Review note', note: 'Note', case_number: 'Case reference',
      extra_time_minutes: 'Extra time (minutes)', delivery_deadline_at: 'Updated deadline',
      original_rider_share: 'Original Rider share (KWD)',
      replacement_rider_share: 'Replacement Rider share (KWD)',
      pickup_location: 'Handover location', location_url: 'Reported location',
      current_location_link: 'Current location',
    };
    const details = Object.entries(labels)
      .filter(([key]) => parsed && parsed[key] != null && parsed[key] !== '')
      .map(([key, label]) => ({ key, label, value: String(parsed?.[key]) }));
    return (
      <View style={{ marginTop: 5, gap: 3 }}>
        {details.filter(item => !['pickup_location','location_url','current_location_link'].includes(item.key)).map(item => (
          <Text key={item.key} style={styles.muted}>{item.label}: {item.value}</Text>
        ))}
        {details.filter(item => ['pickup_location','location_url','current_location_link'].includes(item.key)).map(item => (
          <Pressable key={item.key} accessibilityRole="link" onPress={() => void Linking.openURL(item.value).catch(() => setError('Could not open the location link.'))}>
            <Text style={[styles.muted, { color: RABTA_COLORS.primary, textDecorationLine: 'underline' }]}>{item.label}: Open map</Text>
          </Pressable>
        ))}
      </View>
    );
  }

  function renderHistory() {
    return (
      <>
        {active ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open your active delivery workflow"
            onPress={() => setTab('active')}
            style={[styles.card, { backgroundColor: '#EAF2FF', borderColor: '#8DB5F2', borderWidth: 1.5 }]}
          >
            <Text style={[styles.cardTitle, { color: '#174A91' }]}>ACTIVE DELIVERY · CONTINUE</Text>
            <Text style={{ color: '#174A91', fontWeight: '800', marginTop: 7, textTransform: 'capitalize' }}>{active.status.replace(/_/g, ' ')}</Text>
            <Text style={styles.muted}>Accepted: {new Date(active.accepted_at).toLocaleString()}</Text>
            <Text style={{ color: '#174A91', fontWeight: '800', marginTop: 9 }}>Return to delivery workflow →</Text>
            {(historyEvents[active.id] ?? []).map(event => (
              <View key={event.id} style={styles.stopCard}>
                <Text style={styles.muted}>{event.event_type.replace(/_/g, ' ')} · {new Date(event.created_at).toLocaleString()}</Text>
                {renderHistoryEventDetails(event)}
              </View>
            ))}
          </Pressable>
        ) : null}
        {!history.length ? (
          <View style={styles.card}>
            <Text style={styles.muted}>{active ? 'Completed deliveries will appear below.' : 'No completed task history yet.'}</Text>
          </View>
        ) : null}
        {history.map(task => (
      <View key={task.id} style={styles.card}>
        <Text style={styles.cardTitle}>
          {task.task_type === 'batch' ? 'Bulk delivery' : task.task_type === 'recovery' ? 'Recovery delivery' : 'Delivery task'}
        </Text>
        {historyRefs[task.id]?.label ? (
          <Text style={styles.muted}>
            {historyRefs[task.id]?.label}
            {(historyRefs[task.id]?.orders ?? []).map(o => o.vendor_order_number).filter(Boolean).length
              ? ' · ' + (historyRefs[task.id]?.orders ?? []).map(o => o.vendor_order_number).filter(Boolean).join(', ')
              : ''}
          </Text>
        ) : null}
        <Text style={[styles.status, { color: '#23834D' }]}>
          ●  {task.status.replace(/_/g, ' ')}
        </Text>
        <Text style={styles.muted}>
          Accepted: {new Date(task.accepted_at).toLocaleString()}
        </Text>
        {task.delivered_at && (
          <Text style={styles.muted}>
            Delivered: {new Date(task.delivered_at).toLocaleString()}
          </Text>
        )}
        {(historyEvents[task.id] ?? []).map(event => (
          <View key={event.id} style={styles.stopCard}>
            <Text style={styles.muted}>{event.event_type.replace(/_/g, ' ')} · {new Date(event.created_at).toLocaleString()}</Text>
              {renderHistoryEventDetails(event)}
            </View>
        ))}
      </View>
        ))}
      </>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {tab === 'alerts' ? (
          <View style={styles.notificationHeaderContent}>
            <Pressable accessibilityRole="button" accessibilityLabel={localizeRiderCopy('Back to previous section', language)} onPress={() => setTab(previousTabRef.current)} style={styles.notificationBackButton}>
              <Text style={styles.notificationBackGlyph}>{isRTL ? '›' : '‹'}</Text>
            </Pressable>
            <Text style={styles.notificationHeaderTitle}>Notifications</Text>
          </View>
        ) : (
          <>
            <View><Text style={styles.brand}>RABTA</Text><Text style={styles.headerSubtitle}>RIDER APP</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel="Open notifications" onPress={()=>{ previousTabRef.current = tab; setTab('alerts'); }} style={styles.headerNotification}>
              <Text style={styles.headerNotificationIcon}>🔔</Text>
              {notifications.some(n=>!n.read_at)?<View style={styles.notificationDot}/>:null}
            </Pressable>
          </>
        )}
      </View>

      {!canAcceptTasks && (
        <Text style={styles.notice}>
          Your account is awaiting approval. You may browse available deliveries, but cannot accept tasks yet.
        </Text>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!notice && <Text style={styles.success}>{notice}</Text>}

      {loading ? (
        <View style={{ flex: 1 }} />
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />
          }
        >
          {tab === 'available' && active ? (
            <Pressable accessibilityRole="button" onPress={() => setTab('active')} style={styles.resumeCard}>
              <Text style={styles.resumeKicker}>IN PROGRESS</Text>
              <Text style={styles.resumeTitle}>Resume current delivery</Text>
              <Text style={styles.resumeSub}>{String(active.status).replace(/_/g, ' ')} →</Text>
            </Pressable>
          ) : null}
          {tab === 'available' && (
            <>
              {profile?.suspended_until && new Date(profile.suspended_until).getTime() > Date.now() ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('Account temporarily suspended','تم تعليق الحساب مؤقتًا')}</Text>
                  <Text style={styles.notice}>{t('Your account cannot accept new tasks until ','لا يمكن لحسابك قبول مهام جديدة حتى ')}{new Date(profile.suspended_until).toLocaleString()}</Text>
                  <Text style={styles.muted}>{t('Contact Customer Care if you believe this decision is incorrect.','تواصل مع خدمة العملاء إذا كنت تعتقد أن هذا القرار غير صحيح.')}</Text>
                </View>
              ) : null}
              {available.map(renderAvailable)}
              {recoveryAvailable.length ? (
                <>
                  <Text style={styles.fieldLabel}>{t('REPLACEMENT / RECOVERY TASKS','مهام الاستبدال والاسترداد')}</Text>
                  {recoveryAvailable.map(renderAvailable)}
                </>
              ) : null}
              {!available.length && !recoveryAvailable.length ? <View style={styles.card}>
                <Text style={styles.heading}>No available deliveries</Text>
                <Text style={styles.muted}>New delivery opportunities will appear here.</Text>
              </View> : null}
            </>
          )}

          {tab === 'active' && renderActive()}
          {tab === 'history' && renderHistory()}
          {tab === 'help' && (
            <View style={styles.card}>
              <Text style={styles.heading}>{t('Rider Help & Training','مساعدة السائق والتدريب')}</Text>
              <Text style={styles.muted}>{t('Step-by-step guidance for onboarding, accepting tasks and completing deliveries.','إرشادات خطوة بخطوة للتسجيل وقبول المهام وإكمال التوصيل.')}</Text>
              {helpArticles.length ? helpArticles.map(article => {
                const id = String(article.id ?? article.slug);
                const expanded = expandedHelpArticle === id;
                return <View key={id} style={styles.stopCard}>
                  <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={() => setExpandedHelpArticle(expanded ? null : id)} style={styles.cardHeader}>
                    <Text style={styles.stopTitle}>{language === 'ar' ? String(article.title_ar ?? article.title_en) : String(article.title_en ?? '')}</Text>
                    <Text style={styles.status}>{expanded ? '−' : '+'}</Text>
                  </Pressable>
                  {expanded ? <Text style={[styles.muted,{lineHeight:22,marginTop:10}]}>{language === 'ar' ? String(article.body_ar ?? article.body_en) : String(article.body_en ?? '')}</Text> : null}
                </View>;
              }) : <Text style={styles.muted}>{t('Training guides will appear here when published by RABTA.','ستظهر أدلة التدريب هنا بعد نشرها من ربط.')}</Text>}
              {!!(language==='ar'?supportSettings.support_message_ar:supportSettings.support_message_en)&&<Text style={[styles.muted,{marginTop:14}]}>{language==='ar'?supportSettings.support_message_ar:supportSettings.support_message_en}</Text>}
              {!!(language==='ar'?supportSettings.support_hours_ar:supportSettings.support_hours_en)&&<Text style={styles.muted}>{t('Support hours: ','ساعات الدعم: ')}{language==='ar'?supportSettings.support_hours_ar:supportSettings.support_hours_en}</Text>}
              <View style={styles.stopActions}>
                {!!supportSettings.support_whatsapp&&<Pressable style={styles.smallButton} onPress={()=>void Linking.openURL('https://wa.me/'+supportSettings.support_whatsapp+'?text='+encodeURIComponent('Hello RABTA Support, I need help with my rider account.')).catch(()=>setError('Could not open WhatsApp on this device.'))}><Text style={styles.smallButtonText}>{t('WhatsApp support','دعم واتساب')}</Text></Pressable>}
                {!!supportSettings.support_email&&<Pressable style={styles.smallButton} onPress={()=>void Linking.openURL('mailto:'+supportSettings.support_email+'?subject='+encodeURIComponent('RABTA Rider Support')).catch(()=>setError('Could not open your email app.'))}><Text style={styles.smallButtonText}>{t('Email support','دعم البريد الإلكتروني')}</Text></Pressable>}
              </View>
              {!supportSettings.support_whatsapp&&!supportSettings.support_email&&<Text style={styles.muted}>{t('RABTA support contact details will appear here when configured by an authorized administrator.','ستظهر بيانات الاتصال بدعم ربط هنا بعد إعدادها من قبل مسؤول مخوّل.')}</Text>}
            </View>
          )}
          {tab === 'earnings' && (
            <View style={styles.card}>
              <Text style={styles.heading}>My earnings & payouts</Text>
              <Text style={styles.muted}>Available balance: {Number(payoutOverview.available_balance ?? payoutOverview.available_amount ?? payoutOverview.available ?? 0).toFixed(3)} KWD</Text>
              <Text style={styles.muted}>Reserved / processing: {Number(payoutOverview.reserved_balance ?? payoutOverview.processing_amount ?? payoutOverview.processing ?? 0).toFixed(3)} KWD</Text>
              <Text style={styles.muted}>Total paid: {Number(payoutOverview.paid_balance ?? payoutOverview.paid_amount ?? payoutOverview.paid ?? 0).toFixed(3)} KWD</Text>
              <Text style={styles.fieldLabel}>{'RECENT EARNINGS'}</Text>
              {earningRows.length ? earningRows.slice(0, 15).map((row, i) => (
                <View key={String(row.id ?? i)} style={styles.stopCard}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.stopTitle}>{refLabel(row.order_number, row.vendor_order_number) || 'Delivery'}</Text>
                    <Text style={styles.stopTitle}>{Number(row.amount ?? 0).toFixed(3)} KWD</Text>
                  </View>
                  <Text style={styles.muted}>{row.vendor_name ? `${row.vendor_name} · ` : ''}{String(row.status ?? '').replace(/_/g, ' ')} · {row.created_at ? new Date(row.created_at).toLocaleDateString() : ''}</Text>
                </View>
              )) : <Text style={styles.muted}>No earnings recorded yet.</Text>}
              <Text style={styles.fieldLabel}>REQUEST A WITHDRAWAL</Text>
              <TextInput value={withdrawalAmount} onChangeText={setWithdrawalAmount} keyboardType="decimal-pad" placeholder="Amount in KWD" style={styles.accountInput}/>
              <Button label={accountBusy ? 'Please wait…' : 'Submit withdrawal request'} disabled={accountBusy} onPress={() => void requestPayout()}/>
              <Text style={styles.fieldLabel}>PAYOUT HISTORY</Text>
              {payoutHistory.length ? payoutHistory.map((item, i) => <View key={String(item.id ?? i)} style={styles.stopCard}><Text style={styles.stopTitle}>{Number(item.amount ?? 0).toFixed(3)} KWD · {String(item.status ?? 'pending').replace(/_/g,' ')}</Text><Text style={styles.muted}>{item.created_at ? new Date(String(item.created_at)).toLocaleString() : ''}</Text></View>) : <Text style={styles.muted}>No payout records yet.</Text>}
            </View>
          )}
          {tab === 'profile' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Help & training</Text>
                <Text style={styles.muted}>Open help articles, training guides and support contacts.</Text>
                <Button label="Help & training" onPress={() => setTab('help')} />
              </View>
              <View style={styles.card}>
                <View style={styles.cardHeader}><Text style={styles.cardTitle}>Personal & vehicle profile</Text><Text style={styles.tag}>Profile</Text></View>
                <Text style={styles.muted}>Keep your personal and vehicle information accurate so RABTA can identify and contact you.</Text>
                {([
                  ['full_name','Full name'],['civil_id_number','Civil ID number'],['nationality','Nationality'],
                  ['whatsapp_mobile','WhatsApp number'],['vehicle_registration','Vehicle registration number'],
                ] as const).map(([key,label])=><View key={key} style={{marginTop:10}}>
                  <Text style={styles.fieldLabel}>{label.toUpperCase()}</Text>
                  <TextInput value={String(profile[key]??'')} onChangeText={v=>setProfile(p=>({...p,[key]:v}))} keyboardType={key==='civil_id_number'?'number-pad':key==='whatsapp_mobile'?'phone-pad':'default'} style={styles.accountInput}/>
                </View>)}
                <Text style={styles.fieldLabel}>VEHICLE TYPE</Text>
                <View style={styles.stopActions}>{(['Car','Bike'] as const).map(v=><Pressable key={v} onPress={()=>setProfile(p=>({...p,vehicle_type:v}))} style={[styles.smallButton,profile.vehicle_type===v&&styles.completeButton]}><Text style={styles.smallButtonText}>{v}</Text></Pressable>)}</View>
                <Button label={accountBusy?'Saving…':'Save profile'} disabled={accountBusy} onPress={()=>void saveProfileDetails()}/>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeader}><Text style={styles.cardTitle}>Compliance documents</Text><Text style={styles.tag}>{String(profile.verification_status??'not submitted').replace(/_/g,' ')}</Text></View>
                <Text style={styles.muted}>Upload clear images of both sides of your Civil ID and a current profile photo. Documents are stored privately for authorized compliance review.</Text>
                {([
                  ['civil_id_front_path','Civil ID front'],['civil_id_back_path','Civil ID back'],['profile_photo_path','Rider profile photo'],
                ] as const).map(([key,label])=><View key={key} style={[styles.stopActions,{alignItems:'center',marginTop:12}]}>
                  <View style={{flex:1}}><Text style={styles.stopTitle}>{label}</Text><Text style={styles.muted}>{pendingDocuments[key] ? 'Ready to save' : profile[key]?'Uploaded ✓':'Not uploaded'}</Text></View>
                  <Pressable disabled={accountBusy} style={styles.smallButton} onPress={()=>chooseRiderImage(key)}><Text style={styles.smallButtonText}>{profile[key]||pendingDocuments[key]?'Replace':'Upload'}</Text></Pressable>
                </View>)}
                <Button label={accountBusy?'Saving…':'Save'} disabled={accountBusy||!canSaveCompliance} onPress={()=>void saveComplianceDocuments()}/>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeader}><Text style={styles.cardTitle}>Account details</Text><Text style={styles.tag}>Payouts</Text></View>
                <Text style={styles.muted}>Manage the bank or WAMD destination used for rider payouts.</Text>
                <Text style={styles.fieldLabel}>PAYOUT METHOD</Text>
                <View style={styles.stopActions}>{(['WAMD','IBAN'] as const).map(v=><Pressable key={v} onPress={()=>setPayout(p=>({...p,payout_method:v}))} style={[styles.smallButton,(payout.payout_method??payout.method??'WAMD')===v&&styles.completeButton]}><Text style={styles.smallButtonText}>{v}</Text></Pressable>)}</View>
                <Text style={styles.fieldLabel}>ACCOUNT HOLDER</Text><TextInput value={String(payout.payout_holder??payout.account_holder_name??'')} onChangeText={v=>setPayout(p=>({...p,payout_holder:v}))} style={styles.accountInput}/>
                {(payout.payout_method??payout.method??'WAMD')==='WAMD'
                  ? <><Text style={styles.fieldLabel}>WAMD NUMBER</Text><TextInput value={String(payout.payout_account??payout.wamd_number??'')} onChangeText={v=>setPayout(p=>({...p,payout_account:v}))} keyboardType="phone-pad" style={styles.accountInput}/></>
                  : <><Text style={styles.fieldLabel}>BANK NAME</Text><TextInput value={String(payout.payout_bank??payout.bank_name??'')} onChangeText={v=>setPayout(p=>({...p,payout_bank:v}))} style={styles.accountInput}/><Text style={styles.fieldLabel}>IBAN</Text><TextInput value={String(payout.payout_iban??payout.iban??'')} onChangeText={v=>setPayout(p=>({...p,payout_iban:v}))} autoCapitalize="characters" style={styles.accountInput}/></>}
                <Button label={accountBusy?'Saving…':'Save account details'} disabled={accountBusy} onPress={()=>void savePayoutDetails()}/>
              </View>

              <AccountPreferences />
              {onSignOut?<Pressable style={styles.signOutAccount} onPress={onSignOut}><Text style={styles.signOutAccountText}>Sign out</Text></Pressable>:null}
            </>
          )}
          {tab === 'alerts' && (
            <View style={styles.card}>
              {notifications.some(n=>!n.read_at) && <Button label="Mark all as read" disabled={accountBusy} onPress={()=>void markNotificationsRead(null)}/>}
              {notifications.length ? notifications.map((n,i)=><Pressable key={String(n.id??i)} style={styles.stopCard} onPress={()=>{if(!n.read_at)void markNotificationsRead([String(n.id)]);}}><Text style={styles.stopTitle}>{String(n.title??'RABTA update')}</Text><Text style={styles.muted}>{String(n.body??'')}</Text><Text style={styles.muted}>{n.created_at?new Date(String(n.created_at)).toLocaleString():''}</Text></Pressable>) : <Text style={styles.muted}>No notifications yet.</Text>}
            </View>
          )}

        </ScrollView>
      )}
      {tab !== 'alerts' ? <View style={styles.bottomTabs}>
        {([
          ['available', 'Jobs', '⌂'], ['active', 'Current', '➤'], ['history', 'History', '↺'],
          ['earnings', 'Earnings', '↗'], ['profile', 'Account', '♙'],
        ] as const).map(([value, label, glyph]) => {
          const selected = tab === value || (value === 'profile' && tab === 'help');
          return (
          <Pressable key={value} accessibilityRole="tab" accessibilityLabel={localizeRiderCopy(label, language)} accessibilityState={{ selected }} onPress={() => setTab(value)} style={styles.bottomTab}>
            <Text accessible={false} style={[styles.bottomTabIcon, selected && styles.bottomTabTextActive]}>{glyph}</Text>
            <Text numberOfLines={1} style={[styles.bottomTabText, selected && styles.bottomTabTextActive]}>{label}</Text>
            {value === 'active' && active && !selected ? <View style={styles.tabBadge} /> : null}
            {selected ? <View style={styles.bottomTabIndicator} /> : null}
          </Pressable>
          );
        })}
      </View> : null}
    </View>
  );
}

const createRiderStyles = (isDark: boolean, isRTL: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    direction: isRTL ? 'rtl' : 'ltr',
    backgroundColor: isDark ? '#0D1712' : '#F7F7F5',
  },
  header: {
    backgroundColor: RABTA_COLORS.primary,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 54,
    paddingBottom: 22,
    paddingHorizontal: 22,
  },
  brand: {
    color: '#FFFFFF',
    fontSize: 27,
    fontWeight: '900',
    letterSpacing: 3,
  },
  signOut: { borderWidth: 1, borderColor: '#78978C', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  signOutText: { color: '#FFFFFF', fontWeight: '700' },
  headerNotification: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: '#78978C', alignItems: 'center', justifyContent: 'center', position: 'relative' },
  headerNotificationIcon: { color: '#FFFFFF', fontSize: 23, fontWeight: '800' },
  notificationDot: { position: 'absolute', top: 7, right: 7, width: 8, height: 8, borderRadius: 4, backgroundColor: RABTA_COLORS.accent, borderWidth: 1, borderColor: RABTA_COLORS.primary },
  signOutAccount: { borderWidth: 1, borderColor: isDark ? '#805B5B' : '#D9BABA', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 2, marginBottom: 18, backgroundColor: isDark ? '#302020' : '#FFF9F8' },
  signOutAccountText: { color: isDark ? '#F0B5B5' : '#8B3434', fontWeight: '800', fontSize: 14 },
  accountInput: { borderWidth: 1, borderColor: isDark ? '#40564A' : '#D8E0D9', borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, color: isDark ? '#E3ECE6' : '#26342C', backgroundColor: isDark ? '#1B2822' : '#FFFFFF' },
  headerSubtitle: {
    color: '#D7E8DF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    marginTop: 4,
  },
  notificationHeaderContent: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  notificationHeaderTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  notificationBackButton: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: isDark ? '#263B30' : '#EAF1EC' },
  notificationBackGlyph: { fontSize: 30, lineHeight: 32, fontWeight: '700', color: isDark ? '#E3ECE6' : RABTA_COLORS.primary, textAlign: 'center' },
  bottomTabs: { flexDirection: 'row', backgroundColor: isDark ? '#1B2822' : '#FFFFFF', borderTopWidth: 1, borderTopColor: isDark ? '#34483D' : '#E4E7E3', paddingTop: 5, paddingBottom: 8, elevation: 12 },
  bottomTab: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 5 },
  bottomTabIcon: { color: isDark ? '#AAB9AF' : '#68716B', fontSize: 18, lineHeight: 21, fontWeight: '700', marginBottom: 1 },
  bottomTabText: { color: isDark ? '#AAB9AF' : '#68716B', fontWeight: '700', fontSize: 10 },
  bottomTabTextActive: { color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, fontWeight: '900' },
  bottomTabIndicator: { width: 18, height: 3, borderRadius: 2, backgroundColor: RABTA_COLORS.primary, marginTop: 5 },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  card: {
    backgroundColor: isDark ? '#1B2822' : '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: isDark ? '#34483D' : '#E6E9E5',
    padding: 17,
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  cardTitle: {
    color: isDark ? '#F1F5F2' : '#202923',
    fontSize: 17,
    fontWeight: '800',
  },
  tag: {
    color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary,
    backgroundColor: isDark ? '#263B30' : '#E6F0EA',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 11,
    fontWeight: '700',
  },
  fieldLabel: {
    color: isDark ? '#AAB9AF' : '#78817A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 15,
    marginBottom: 5,
  },
  address: {
    color: isDark ? '#E3ECE6' : '#27322B',
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '500',
  },
  muted: {
    color: isDark ? '#AAB9AF' : '#737D75',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 7,
  },
  stopRow: {
    flexDirection: 'row',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: isDark ? '#2C3D33' : '#EEF0ED',
  },
  stopNumber: {
    color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary,
    fontWeight: '800',
    marginRight: 10,
  },
  stopTitle: {
    color: isDark ? '#E3ECE6' : '#26342C',
    fontSize: 13,
    fontWeight: '700',
  },
  stopCard: {
    padding: 12,
    backgroundColor: isDark ? '#111D17' : '#F7F8F6',
    borderRadius: 10,
    marginTop: 8,
  },
  stopActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  smallButton: {
    backgroundColor: isDark ? '#202F27' : '#FFFFFF',
    borderWidth: 1,
    borderColor: isDark ? '#60796A' : '#B8C9BD',
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderRadius: 11,
  },
  completeButton: {
    backgroundColor: isDark ? '#263F30' : '#EDF6EF',
    borderColor: isDark ? '#76A987' : '#78A889',
  },
  skipButton: {
    backgroundColor: isDark ? '#3A2C1D' : '#FFF7EB',
    borderColor: isDark ? '#A47A42' : '#D8B783',
  },
  smallButtonText: {
    color: isDark ? '#E3ECE6' : '#294337',
    fontSize: 12,
    fontWeight: '700',
  },
  status: {
    color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary,
    fontWeight: '800',
    textTransform: 'capitalize',
    marginTop: 8,
  },
  heading: {
    color: isDark ? '#E3ECE6' : '#26342C',
    fontSize: 17,
    fontWeight: '800',
  },
  button: {
    backgroundColor: isDark ? '#21352A' : '#F1F6F2',
    borderWidth: 1,
    borderColor: isDark ? '#6D957B' : '#91AD99',
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  buttonPressed: { opacity: 0.72, transform: [{ scale: 0.99 }] },
  disabled: {
    opacity: 0.4,
  },
  buttonText: {
    color: isDark ? '#D5EBDD' : RABTA_COLORS.primary,
    fontSize: 14,
    fontWeight: '800',
  },
  notice: {
    color: isDark ? '#E7B66D' : '#805600',
    backgroundColor: isDark ? '#392D1B' : '#FFF1D6',
    padding: 13,
    margin: 12,
    borderRadius: 10,
    lineHeight: 19,
  },
  error: {
    color: '#A42626',
    backgroundColor: isDark ? '#3A211F' : '#FCE8E6',
    padding: 12,
    margin: 12,
    borderRadius: 10,
  },
  success: {
    color: isDark ? RABTA_COLORS.primaryOnDark : '#17613D',
    backgroundColor: isDark ? '#20392B' : '#E4F3E9',
    padding: 12,
    margin: 12,
    borderRadius: 10,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  jobCard: { backgroundColor: isDark ? '#1B2822' : '#FFFFFF', borderRadius: 24, borderWidth: 1, borderColor: isDark ? '#34483D' : '#E3E8E6', padding: 18, marginBottom: 16, gap: 12 },
  refText: { color: isDark ? '#E3ECE6' : '#0E1A2B', fontWeight: '800', fontSize: 14, marginTop: 2 },
  refList: { gap: 2 },
  chip: { backgroundColor: isDark ? '#12352D' : '#E6F6F1', color: isDark ? '#2DD4A8' : '#00574A', fontWeight: '800', fontSize: 12, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' },
  chipAccent: { backgroundColor: isDark ? '#3A2A06' : '#FFF3D6', color: isDark ? '#FFB020' : '#6B4600' },
  chipBlue: { backgroundColor: '#EAF2FF', color: '#174A91', fontWeight: '800', fontSize: 11, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden', letterSpacing: 1 },
  payRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  payAmount: { color: isDark ? '#F1F5F2' : '#0E1A2B', fontSize: 32, fontWeight: '900', letterSpacing: -0.5 },
  payUnit: { fontSize: 14, fontWeight: '700', color: isDark ? '#AAB9AF' : '#5B6B77' },
  statRow: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, backgroundColor: isDark ? '#14201A' : '#F6F8F7', borderRadius: 14, paddingVertical: 10, alignItems: 'center' },
  statValue: { color: isDark ? '#F1F5F2' : '#0E1A2B', fontWeight: '800', fontSize: 15 },
  statLabel: { color: isDark ? '#AAB9AF' : '#5B6B77', fontSize: 11, fontWeight: '600', marginTop: 2 },
  progressBlock: { backgroundColor: '#EAF2FF', borderColor: '#8DB5F2', borderWidth: 1, borderRadius: 18, padding: 14, marginBottom: 14, gap: 8 },
  stepRow: { flexDirection: 'row', justifyContent: 'space-between' },
  stepLabel: { color: '#5B7BA8', fontWeight: '700', fontSize: 12 },
  stepLabelOn: { color: '#174A91', fontWeight: '900' },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: '#CFE0F7', overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: '#174A91' },
  resumeCard: { backgroundColor: '#174A91', borderRadius: 22, padding: 18, marginBottom: 16, gap: 4 },
  resumeKicker: { color: '#BFD6F5', fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  resumeTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  resumeSub: { color: '#DCE9FB', fontWeight: '700', textTransform: 'capitalize' },
  tabBadge: { position: 'absolute', top: 4, right: '30%', width: 9, height: 9, borderRadius: 5, backgroundColor: '#174A91' },
});