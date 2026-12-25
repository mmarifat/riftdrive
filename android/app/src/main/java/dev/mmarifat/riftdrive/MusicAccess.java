package dev.mmarifat.riftdrive;

import android.service.notification.NotificationListenerService;

/**
 * Android only tells an app what is playing if the owner gives it notification access, which needs a service like
 * this one. It is empty on purpose: the app never looks at a notification.
 */
public class MusicAccess extends NotificationListenerService {}
