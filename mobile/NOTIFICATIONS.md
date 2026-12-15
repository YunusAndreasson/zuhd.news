# Reading Zuhd outside the app

## Decision

Keep the existing daily briefing and breaking schedule. Improve what a reader learns in the first two lines before adding custom UI. The following notification changes are recommendations for a separate rollout. No production payload, permission flow or registration schema changes accompany the widget update.

## What the current build can do

The checked versions are expo-notifications 58.1.11, expo-widgets 58.0.31 with the local patch, @expo/ui 58.1.0 and expo-audio 58.0.12. The [Expo push service fields](https://docs.expo.dev/push-notifications/sending-notifications/) differ from local notification inputs. Send categoryId and threadId through Expo. The received notification exposes categoryIdentifier and threadIdentifier.

| Priority | Feature | Recommendation and constraint |
| --- | --- | --- |
| 1 | Expanded text | Keep the story's headline instead of overwriting it in withPushBody. Put the complete wire fact first in the body. Add one verified consequence only when the article supplies it and it adds information. ExpoNotificationBuilder already applies BigTextStyle. There is one body, so the first line must work on its own. |
| 1 | Daily briefing | Keep the topic line drawn from the actual recording. Add duration to the title only when its edition and generation match. Avoid “today” for an edition that may arrive on another local date. Use the existing date-based route. |
| 1 | Expiration | Set an absolute expiration two hours after breaking publication and at the next UTC edition boundary for the briefing. Skip expired sends. Expiration controls delivery attempts, not items already displayed. |
| 1 | Delivery accounting | sendBatch currently counts a successful HTTP envelope even if every ticket failed. Count individual accepted tickets, report partial failures and retain accepted IDs for receipt lookup. Never replay a successful batch to repair another. |
| 2 | Actions | Register stable categories before enabling categoryId. Keep the default tap. A Save action must resolve the exact story, insert once, persist immediately and never toggle off. Start with foreground confirmation. A killed iOS app cannot rely on a JS listener for a background action. Android has a task callback, but asynchronous work can expire. A Listen button duplicates today's tap unless a separate reading destination exists. |
| 2 | Grouping | Group follow-ups by a verified editorial thread using threadId. Grouping preserves separate stories. Use collapseId only for interchangeable revisions and Android tag for replacing a displayed revision. Never collapse all breaking stories into one. Keep IDs short and stable. |
| 2 | Privacy and summaries | Use category previewPlaceholder when previews are hidden. Keep titles and subtitles hidden with them. Test iOS relevanceScore only for choosing the lead among Zuhd alerts. Keep Focus and notification summaries under reader control. Avoid critical or time-sensitive escalation, badges and additional sounds. |
| 3 | Rich media | Use richContent.image only for an informative public map or chart with a legible text equivalent. The installed Android builder sets a large icon, which is too small for detailed charts. iOS requires a signed Notification Service Extension and mutableContent. Always deliver useful text on timeout, offline or attachment failure. |
| 3 | Custom layouts | Android createCustomNotification supports collapsed, expanded and heads-up RemoteViews. It posts locally and cannot restyle an existing remote push automatically. A second local post risks duplicates, and a data-only delivery path depends on background execution. Keep standard remote presentation. |
| 3 | Live events | Use ActivityKit only for a reader-selected event with a defined end, reliable updates and an expiry. It requires separate activity tokens and backend support. For audio, the existing media session already supplies playback, seeking and progress. |

## Delivery and privacy checks before rollout

- Keep slug and url for stories, kind and date for briefings, the existing channel IDs, the seven-day deduplication key and the 100-recipient batch limit. Check the serialized UTF-8 payload against the 4 KiB provider limit. Test a released app with every new field and a new app with legacy payloads.
- Use a scheduled worker for [Expo receipts](https://docs.expo.dev/push-notifications/sending-notifications/#push-receipts) around 15 minutes after sending. Expire temporary ticket mappings within 24 hours. Count provider acceptance separately from device delivery, which receipts cannot prove. Retire DeviceNotRegistered tokens only if the registration still matches. Bound retries to transient errors and the original expiry. Never log tokens, article identities or individual reading behavior.
- Registration currently refreshes after 80 days and expires after 90. A successful push does not renew consent. Evaluate a background renewal during the last ten days only with persisted consent, current OS permission and serialized opt-out handling. A suspended app may miss this window. Keep the disclosed expiry.
- If channel choices are introduced, store only briefing and breaking flags with the token. Treat legacy registrations as both. Confirm server support before exposing controls. Delete when both are disabled, retry offline changes and update app, web and store disclosures together.
- On both platforms check collapsed, expanded, grouped, foreground, background, cold start, locked, previews hidden and large type. Android's current foreground handler suppresses sound, which also suppresses the heads-up banner. Keep that deliberate quiet behavior unless explicitly changed. Test ticket-only failures, partial batches, invalid credentials, token rotation, duplicate sends and delayed receipts with mocks.

## Widgets and reading

The news widget shows the edition time separately from the age of each story. The build writes up to six headlines per section to `/api/widget-news.json`. Ship the endpoint and post-cycle hook before distributing native runtime 2.23.4. A successful systemd cycle with `PUSH_SECRET` requests a data-only Expo push for registrations advertising `widgetRefresh: 1`. No widget placement or section is sent. Check the post-cycle journal for failures.

WidgetKit requests a new timeline after 30 minutes. Android uses its 30-minute launcher update and a network-constrained job. Both can fetch headlines independently of the app and preserve newer content and local maps on matching editions. The app requests a 15-minute background interval and repairs missed widget writes from its restored feed. Silent delivery and scheduling are best effort. [WidgetKit scheduling](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date) and [Android Lock Screen hosts](https://android-developers.googleblog.com/2025/03/widgets-on-lock-screen-faq.html) vary by device.

Check the real widget gallery and placed instances. Verify the headline opens the same expanded story from foreground, cold launch and offline cache. Check the archive fallback, cancellation when a newer story wins, a missing story and a retryable outage. Confirm that public widget labels reveal no saved or listened state. Check playback on the media surface through pause, seek, interruption, recording replacement and completion. Do not equate opening an alert with reading it.
