# RABTA Rider Safety & Emergency Response

**Status:** Isolated-branch implementation; migration not applied.  
**Emergency number:** Kuwait Police, Ambulance and Fire — 112 (Kuwait Ministry of Interior official emergency contact).

## Rider experience

- A signed-in Rider can open the emergency report from any Rider app page, whether or not an active task exists.
- The app prominently instructs the Rider to call 112 first when anyone is in immediate danger. Submitting a RABTA report does not contact emergency services and does not replace calling them.
- The Rider selects an emergency type (accident, medical, threat/violence, unsafe location, vehicle breakdown or other) and enters a short description.
- The Rider may explicitly opt to share the current GPS location for that report. The default is off. If the Rider does not opt in, no coordinates are included in the emergency report.
- If a task is selected, the database verifies that it belongs to the signed-in Rider and derives its stage from the linked delivery records. A Rider can also report an emergency when off-task.
- The emergency flow does not request recipient OTPs or delivery/pickup photos.

## Server-side report

Migration pack `07-rider-emergency-response.sql` adds a private report table and authenticated submission RPC. A valid report:
1. Is bound to `auth.uid()` and an existing Rider profile.
2. Validates the optional task belongs to that Rider.
3. Validates category, description and paired GPS coordinates.
4. Stores only the optional one-time coordinates supplied with that report, with a capture timestamp.
5. Creates a critical `admin_incidents` record and urgent `admin_support_cases` record.
6. Inserts an in-app emergency notification for each active Admin staff account.
7. Returns a report reference to the Rider.

No continuous GPS stream is added by this emergency feature. Existing task-location features are unchanged.

## Admin response

The Admin workspace adds a Rider Safety & Incident Response queue for staff with the existing `incidents.view` permission. Staff with `incidents.manage` can:
- Acknowledge the report.
- Mark the response as underway.
- Resolve it with a required response note.
- Mark a false alarm with a required explanation.

The queue displays GPS only when the Rider opted to share it, and displays the location capture timestamp. Admin status changes update the linked incident and support case, append to the incident event history and write to the Admin audit log. The existing `my_notifications` RPC is used to show the active Admin user's in-app emergency alerts.

**Push delivery is not claimed.** The current rider push dispatcher is for Rider task notifications and is not deployed as an Admin emergency alert channel. Admins see in-app notification records and the emergency queue when they open/refresh the workspace.

## Safety and privacy boundaries

- RABTA does not automatically call emergency services or claim that an Admin has seen the report.
- The app must not say "help is on the way" merely because a report was submitted.
- GPS is opt-in per report; no background or continuous emergency-specific location collection is added.
- Emergency reports are not a consumer/customer profile and do not create a separate recipient account.
- Reports are triaged by people. No AI inference, automatic guilt finding, rider punishment or automatic suspension is allowed.
- A retention period, legal basis, access review and deletion policy for emergency records still require explicit owner/compliance approval before production deployment.

## Migration and release boundary

The migration depends on the existing Admin incidents/support schema and incident event-history migration pack 04. It has not been applied to the connected Supabase project. The Rider UI and Admin queue are not live until the migration and all prerequisite migration packs are separately reviewed, tested in a disposable/staging environment, and approved for deployment.

## Official emergency reference

Kuwait Ministry of Interior — [Emergency Contact: Police, Ambulance & Fire (112)](https://www.moi.gov.kw/main/eservices/servicecentres?culture=en).
