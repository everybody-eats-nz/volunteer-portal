import { prisma } from "@/lib/prisma";
import { NotificationType, Prisma } from "@/generated/client";
import {
  isUserConnected,
  sendNotificationToUser,
  updateUnreadCount,
} from "./notification-helpers";
import { sendPushToUser, sendPushToUsers } from "./services/expo-push";
import { offerDeadlineLabel } from "@/lib/waitlist";
import { adminShiftHref } from "@/lib/admin-shift-links";

export interface CreateNotificationParams {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  actionUrl?: string;
  relatedId?: string;
}

/**
 * Create a new notification for a user
 */
export async function createNotification(params: CreateNotificationParams) {
  try {
    const notification = await prisma.notification.create({
      data: {
        userId: params.userId,
        type: params.type,
        title: params.title,
        message: params.message,
        actionUrl: params.actionUrl,
        relatedId: params.relatedId,
      },
    });

    // Send notification via Better-SSE (fire-and-forget to avoid blocking the
    // response if the SSE writer hangs due to backpressure or stale connections)
    sendNotificationToUser(params.userId, {
      title: params.title,
      message: params.message,
      type: "info",
      actionUrl: params.actionUrl,
      metadata: {
        notificationId: notification.id,
        type: params.type,
        relatedId: params.relatedId,
        createdAt: notification.createdAt,
      },
    }).catch((err) => console.error("Error sending SSE notification:", err));

    // Update unread count (fire-and-forget)
    getUnreadNotificationCount(params.userId)
      .then((unreadCount) => {
        updateUnreadCount(params.userId, unreadCount).catch((err) =>
          console.error("Error sending SSE unread count update:", err)
        );
        // Dispatch to mobile push in parallel. The badge count is the current
        // unread total so the app icon stays in sync with the in-app inbox.
        sendPushToUser(params.userId, {
          title: params.title,
          body: params.message,
          badge: unreadCount,
          data: {
            notificationId: notification.id,
            type: params.type,
            relatedId: params.relatedId,
            actionUrl: params.actionUrl,
          },
        }).catch((err) =>
          console.error("Error sending push notification:", err)
        );
      })
      .catch((err) => console.error("Error computing unread count:", err));

    return notification;
  } catch (error) {
    console.error("Error creating notification:", error);
    throw error;
  }
}

export interface CreateNotificationsForUsersParams {
  userIds: string[];
  type: NotificationType;
  title: string;
  message: string;
  actionUrl?: string;
  relatedId?: string;
}

/**
 * Create the same notification for many users in one go. Uses a single
 * `createMany` for the database inserts, a single batched Expo push call
 * (with per-user badge counts), and per-user SSE fan-out in parallel.
 *
 * Caller is responsible for filtering `userIds` by any per-user opt-in flags.
 */
export async function createNotificationsForUsers(
  params: CreateNotificationsForUsersParams
) {
  const userIds = Array.from(new Set(params.userIds));
  if (userIds.length === 0) return { count: 0 };

  try {
    const result = await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: params.type,
        title: params.title,
        message: params.message,
        actionUrl: params.actionUrl,
        relatedId: params.relatedId,
      })),
    });

    // Fan out SSE + push. All fire-and-forget so the admin request returns
    // quickly even if a subset of SSE writers hang on backpressure.
    const unreadCounts = await prisma.notification.groupBy({
      by: ["userId"],
      where: { userId: { in: userIds }, isRead: false },
      _count: { _all: true },
    });
    const badgeByUserId = new Map(
      unreadCounts.map((row) => [row.userId, row._count._all])
    );

    // Skip SSE for users with no active connection — this is a cheap
    // in-memory check that avoids per-user log spam when most recipients
    // aren't online (e.g. an admin sending a shortage blast at 2am).
    for (const userId of userIds) {
      if (!isUserConnected(userId)) continue;
      const unreadCount = badgeByUserId.get(userId) ?? 0;
      sendNotificationToUser(userId, {
        title: params.title,
        message: params.message,
        type: "info",
        actionUrl: params.actionUrl,
        metadata: {
          type: params.type,
          relatedId: params.relatedId,
        },
      }).catch((err) => console.error("Error sending SSE notification:", err));
      updateUnreadCount(userId, unreadCount).catch((err) =>
        console.error("Error sending SSE unread count update:", err)
      );
    }

    sendPushToUsers(
      userIds,
      {
        title: params.title,
        body: params.message,
        data: {
          type: params.type,
          relatedId: params.relatedId,
          actionUrl: params.actionUrl,
        },
      },
      badgeByUserId
    ).catch((err) => console.error("Error sending batched push:", err));

    return result;
  } catch (error) {
    console.error("Error creating batched notifications:", error);
    throw error;
  }
}

/**
 * Get unread notifications for a user
 */
export async function getUnreadNotifications(userId: string) {
  try {
    const notifications = await prisma.notification.findMany({
      where: {
        userId,
        isRead: false,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return notifications;
  } catch (error) {
    console.error("Error fetching unread notifications:", error);
    throw error;
  }
}

/**
 * Get all notifications for a user (paginated)
 */
export async function getNotifications(
  userId: string,
  limit: number = 20,
  offset: number = 0
) {
  try {
    const notifications = await prisma.notification.findMany({
      where: {
        userId,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: limit,
      skip: offset,
    });

    const totalCount = await prisma.notification.count({
      where: {
        userId,
      },
    });

    return {
      notifications,
      totalCount,
      hasMore: offset + limit < totalCount,
    };
  } catch (error) {
    console.error("Error fetching notifications:", error);
    throw error;
  }
}

/**
 * Mark notification as read
 */
export async function markNotificationAsRead(
  notificationId: string,
  userId: string
) {
  try {
    const notification = await prisma.notification.update({
      where: {
        id: notificationId,
        userId, // Ensure user owns the notification
      },
      data: {
        isRead: true,
      },
    });

    // Update unread count via Better-SSE (fire-and-forget to avoid blocking the response
    // if the SSE writer hangs due to backpressure or stale connections)
    getUnreadNotificationCount(userId)
      .then((unreadCount) => updateUnreadCount(userId, unreadCount))
      .catch((err) => console.error("Error sending SSE unread count update:", err));

    return notification;
  } catch (error) {
    console.error("Error marking notification as read:", error);
    throw error;
  }
}

/**
 * Mark all notifications as read for a user
 */
export async function markAllNotificationsAsRead(userId: string) {
  try {
    const result = await prisma.notification.updateMany({
      where: {
        userId,
        isRead: false,
      },
      data: {
        isRead: true,
      },
    });

    // Update unread count via Better-SSE (fire-and-forget to avoid blocking the response
    // if the SSE writer hangs due to backpressure or stale connections)
    updateUnreadCount(userId, 0).catch((err) =>
      console.error("Error sending SSE unread count update:", err)
    );

    return result;
  } catch (error) {
    console.error("Error marking all notifications as read:", error);
    throw error;
  }
}

/**
 * Delete a notification
 */
export async function deleteNotification(
  notificationId: string,
  userId: string
) {
  try {
    const notification = await prisma.notification.delete({
      where: {
        id: notificationId,
        userId, // Ensure user owns the notification
      },
    });

    return notification;
  } catch (error) {
    console.error("Error deleting notification:", error);
    throw error;
  }
}

/**
 * Get unread notification count for a user
 */
export async function getUnreadNotificationCount(userId: string) {
  try {
    const count = await prisma.notification.count({
      where: {
        userId,
        isRead: false,
      },
    });

    return count;
  } catch (error) {
    console.error("Error fetching unread notification count:", error);
    throw error;
  }
}

// Notification creators for specific events

/**
 * Create a friend request received notification
 */
export async function createFriendRequestNotification(
  recipientUserId: string,
  senderName: string,
  friendRequestId: string,
  senderUserId?: string
) {
  const actionUrl = senderUserId
    ? `/friends?tab=requests&fromUserId=${senderUserId}`
    : "/friends?tab=requests";

  return createNotification({
    userId: recipientUserId,
    type: "FRIEND_REQUEST_RECEIVED",
    title: "New friend request",
    message: `${senderName} sent you a friend request`,
    actionUrl,
    relatedId: friendRequestId,
  });
}

/**
 * Create a friend request accepted notification
 */
export async function createFriendRequestAcceptedNotification(
  recipientUserId: string,
  accepterName: string,
  friendshipId: string,
  accepterUserId?: string
) {
  const actionUrl = accepterUserId
    ? `/friends/${accepterUserId}`
    : "/friends";

  return createNotification({
    userId: recipientUserId,
    type: "FRIEND_REQUEST_ACCEPTED",
    title: "Friend request accepted",
    message: `${accepterName} accepted your friend request`,
    actionUrl,
    relatedId: friendshipId,
  });
}

/**
 * Create a shift confirmed notification
 */
export async function createShiftConfirmedNotification(
  userId: string,
  shiftName: string,
  shiftDate: string,
  shiftId: string
) {
  return createNotification({
    userId,
    type: "SHIFT_CONFIRMED",
    title: "Shift confirmed",
    message: `Your ${shiftName} shift on ${shiftDate} has been confirmed`,
    actionUrl: `/shifts/${shiftId}`,
    relatedId: shiftId,
  });
}

/**
 * Create a shift waitlisted notification
 */
export async function createShiftWaitlistedNotification(
  userId: string,
  shiftName: string,
  shiftDate: string,
  shiftId: string
) {
  return createNotification({
    userId,
    type: "SHIFT_WAITLISTED",
    title: "Added to waitlist",
    message: `You've been added to the waitlist for ${shiftName} on ${shiftDate}`,
    actionUrl: "/shifts/mine",
    relatedId: shiftId,
  });
}

/**
 * An admin put this volunteer on the waitlist. They never said they wanted to
 * wait, so they are asked to keep the place: no place is offered to them until
 * they do.
 */
export async function createWaitlistConfirmRequestNotification(
  userId: string,
  shiftName: string,
  shiftDate: string,
  shiftId: string
) {
  return createNotification({
    userId,
    type: "SHIFT_WAITLISTED",
    title: "Keep your waitlist place?",
    message: `The team has put you on the waitlist for ${shiftName} on ${shiftDate}. Let us know you'd still like a place, and we'll offer you one if it opens up.`,
    // Web shows the question on /shifts/mine; mobile opens that shift, where
    // the keep/leave buttons live.
    actionUrl: `/shifts/mine?confirmWaitlist=${shiftId}`,
    relatedId: shiftId,
  });
}

/**
 * Tell a waitlisted volunteer that a place has opened up and is theirs if they
 * take it.
 *
 * The deadline is in the message rather than only on the screen behind it: a
 * push that says "a spot opened up" without saying how long you have is an
 * invitation to find out too late.
 */
export async function createWaitlistOfferNotification(params: {
  userId: string;
  shiftName: string;
  shiftDate: string;
  shiftId: string;
  expiresAt: Date;
}) {
  return createNotification({
    userId: params.userId,
    type: "SHIFT_WAITLIST_OFFER",
    title: "A spot just opened up",
    message: `A place on ${params.shiftName} (${params.shiftDate}) is yours if you want it. Accept by ${offerDeadlineLabel(params.expiresAt)} or it goes to the next person.`,
    // Web shows the offer as a banner on /shifts/mine; mobile reads ?offer=
    // and opens that shift directly, where the accept/decline lives.
    actionUrl: `/shifts/mine?offer=${params.shiftId}`,
    relatedId: params.shiftId,
  });
}

/**
 * Notify the owner of a feed item that someone liked it.
 *
 * Coalesces while the previous notification is still unread: a second liker
 * updates the existing notification in place ("Sarah and 2 others liked your
 * achievement") and re-broadcasts SSE, but does not send a fresh push — that
 * would spam the owner with one push per like. Once the owner marks it read,
 * the next like creates a new notification (and a new push).
 */
export async function notifyFeedItemLiked(args: {
  recipientUserId: string;
  feedItemId: string;
  itemLabel: string;
  actorName: string;
}) {
  const { recipientUserId, feedItemId, itemLabel, actorName } = args;
  const actionUrl = `/dashboard?feedItemId=${encodeURIComponent(feedItemId)}`;

  const existing = await prisma.notification.findFirst({
    where: {
      userId: recipientUserId,
      type: "FEED_ITEM_LIKED",
      relatedId: feedItemId,
      isRead: false,
    },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    const likeCount = await prisma.feedLike.count({
      where: { feedItemId },
    });
    const othersCount = Math.max(likeCount - 1, 0);
    const title = "New like on your post";
    const message =
      othersCount > 0
        ? `${actorName} and ${othersCount} ${
            othersCount === 1 ? "other" : "others"
          } liked ${itemLabel}`
        : `${actorName} liked ${itemLabel}`;

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { title, message, createdAt: new Date() },
    });

    // SSE update only — no new push. Owner already has an unread banner.
    sendNotificationToUser(recipientUserId, {
      title,
      message,
      type: "info",
      actionUrl,
      metadata: {
        notificationId: updated.id,
        type: "FEED_ITEM_LIKED",
        relatedId: feedItemId,
        coalesced: true,
      },
    }).catch((err) =>
      console.error("Error sending SSE notification (coalesced like):", err)
    );

    return updated;
  }

  return createNotification({
    userId: recipientUserId,
    type: "FEED_ITEM_LIKED",
    title: "New like on your post",
    message: `${actorName} liked ${itemLabel}`,
    actionUrl,
    relatedId: feedItemId,
  });
}

// Max characters of the original comment to surface as the push body. Keeps
// the banner readable on a small screen; the user opens the thread for full
// context.
const COMMENT_SNIPPET_MAX_LENGTH = 80;

function snippetOf(commentText: string): string {
  if (commentText.length <= COMMENT_SNIPPET_MAX_LENGTH) return commentText;
  return `${commentText.slice(0, COMMENT_SNIPPET_MAX_LENGTH - 3)}…`;
}

/**
 * Notify the owner of a feed item that someone commented. One notification
 * per comment — comments are conversational and the snippet is informative.
 */
export async function notifyFeedItemCommented(args: {
  recipientUserId: string;
  feedItemId: string;
  itemLabel: string;
  actorName: string;
  commentText: string;
}) {
  const { recipientUserId, feedItemId, itemLabel, actorName, commentText } =
    args;
  const snippet = snippetOf(commentText);

  return createNotification({
    userId: recipientUserId,
    type: "FEED_ITEM_COMMENTED",
    title: `${actorName} commented on ${itemLabel}`,
    message: snippet,
    actionUrl: `/dashboard?feedItemId=${encodeURIComponent(feedItemId)}`,
    relatedId: feedItemId,
  });
}

/**
 * Notify everyone else who has previously commented on the same feed item
 * ("thread participants") that there is a new reply. Caller is responsible
 * for filtering out the actor and the feed item owner — the owner already
 * receives a FEED_ITEM_COMMENTED notification.
 */
export async function notifyFeedItemCommentReply(args: {
  recipientUserIds: string[];
  feedItemId: string;
  actorName: string;
  commentText: string;
}) {
  const { recipientUserIds, feedItemId, actorName, commentText } = args;
  if (recipientUserIds.length === 0) return { count: 0 };

  const snippet = snippetOf(commentText);

  return createNotificationsForUsers({
    userIds: recipientUserIds,
    type: "FEED_ITEM_COMMENT_REPLY",
    title: `${actorName} also commented`,
    message: snippet,
    actionUrl: `/dashboard?feedItemId=${encodeURIComponent(feedItemId)}`,
    relatedId: feedItemId,
  });
}

/**
 * Notify the restaurant managers for a shift's location that a volunteer has
 * signed up and is waiting on approval. Mirrors the shift-cancellation manager
 * notification, but for inbound pending signups.
 *
 * Recipients are restaurant managers whose assigned `locations` include the
 * shift's location and who have `receiveNotifications` enabled (the toggle on
 * the admin restaurant-managers page). Bell + push via
 * `createNotificationsForUsers`. No-ops when the shift has no location or no
 * manager is assigned to it.
 *
 * Safe to call fire-and-forget after a signup is created — re-reads the signup
 * so it only fires when the status is still PENDING / REGULAR_PENDING (i.e. it
 * wasn't auto-approved).
 */
export async function notifyManagersOfPendingSignup(
  signupId: string
): Promise<void> {
  const signup = await prisma.signup.findUnique({
    where: { id: signupId },
    select: {
      status: true,
      user: {
        select: { firstName: true, lastName: true, name: true, email: true },
      },
      shift: {
        select: {
          id: true,
          location: true,
          start: true,
          shiftType: { select: { name: true } },
        },
      },
    },
  });

  if (!signup) return;
  if (signup.status !== "PENDING" && signup.status !== "REGULAR_PENDING") return;

  const location = signup.shift.location;
  if (!location) return;

  const managers = await prisma.restaurantManager.findMany({
    where: {
      locations: { has: location },
      receiveNotifications: true,
      user: { role: "ADMIN" },
    },
    select: { userId: true },
  });
  if (managers.length === 0) return;

  const volunteerName =
    [signup.user.firstName, signup.user.lastName].filter(Boolean).join(" ") ||
    signup.user.name ||
    signup.user.email;

  const dateLabel = new Intl.DateTimeFormat("en-NZ", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Pacific/Auckland",
  }).format(signup.shift.start);

  await createNotificationsForUsers({
    userIds: managers.map((m) => m.userId),
    type: "SHIFT_SIGNUP_REQUEST",
    title: "New signup to review",
    message: `${volunteerName} signed up for ${signup.shift.shiftType.name} on ${dateLabel} at ${location}`,
    actionUrl: adminShiftHref(signup.shift.id),
    relatedId: signup.shift.id,
  });
}

/**
 * Create a shift canceled notification
 */
export async function createShiftCanceledNotification(
  userId: string,
  shiftName: string,
  shiftDate: string,
  shiftId: string
) {
  return createNotification({
    userId,
    type: "SHIFT_CANCELED",
    title: "Shift canceled",
    message: `Your ${shiftName} shift on ${shiftDate} has been canceled by an administrator`,
    actionUrl: `/shifts/${shiftId}`,
    relatedId: shiftId,
  });
}

/**
 * Tell a volunteer the team declined their pending signup.
 *
 * Separate from {@link createShiftCanceledNotification} for the same reason the
 * waitlist removal is: they never held a place, so "your shift has been
 * canceled" describes something that didn't happen. Matches the tone of the
 * "not needed" email that goes out alongside it.
 */
export async function createSignupDeclinedNotification(
  userId: string,
  shiftName: string,
  shiftDate: string,
  shiftId: string
) {
  return createNotification({
    userId,
    type: "SHIFT_CANCELED",
    title: "Not needed this time",
    message: `Thanks for putting your hand up for ${shiftName} on ${shiftDate}. We have all the help we need for this one, so we haven't given you a place.`,
    actionUrl: `/shifts/${shiftId}`,
    relatedId: shiftId,
  });
}

/**
 * Tell a volunteer their pending signup was released because the shift filled
 * before it could be approved, and they'd asked not to go on the waitlist.
 *
 * Worded as "filled up" rather than "canceled": nothing they held was taken
 * away, and they chose this outcome when they signed up.
 */
export async function createShiftFilledNotification(
  userId: string,
  shiftName: string,
  shiftDate: string,
  shiftId: string
) {
  return createNotification({
    userId,
    type: "SHIFT_CANCELED",
    title: "Shift filled up",
    message: `${shiftName} on ${shiftDate} filled up before we could confirm you. As you asked, we haven't put you on the waitlist.`,
    actionUrl: `/shifts/${shiftId}`,
    relatedId: shiftId,
  });
}

/**
 * Create a waitlist-removal notification.
 *
 * Separate from {@link createShiftCanceledNotification} because a waitlisted
 * volunteer never held a spot - telling them their shift was canceled implies
 * they had one, which reads as a demotion rather than "we didn't need the extra
 * hands this time".
 */
export async function createWaitlistRemovedNotification(
  userId: string,
  shiftName: string,
  shiftDate: string,
  shiftId: string
) {
  return createNotification({
    userId,
    type: "SHIFT_CANCELED",
    title: "Removed from waitlist",
    message: `You've been taken off the waitlist for ${shiftName} on ${shiftDate}`,
    actionUrl: `/shifts/${shiftId}`,
    relatedId: shiftId,
  });
}

/**
 * Deep-link action URLs that point at a single shift. Notifications store these
 * in `actionUrl`, but the Notification model has no FK/cascade to Shift, so when
 * a shift is deleted these links survive and render "Shift not found" when
 * tapped. Both shapes are covered:
 *  - `/shifts/{id}` — volunteer-facing (SHIFT_CONFIRMED, SHIFT_CANCELED,
 *    single-shift SHIFT_SHORTAGE)
 *  - `/admin/shifts/{id}` — admin-facing (SHIFT_SIGNUP_REQUEST,
 *    SHIFT_CANCELLATION_MANAGER)
 * Multi-shift links (`/shifts/mine`, `/shifts/details?date=...`) embed no id and
 * are intentionally not matched.
 */
function shiftActionUrls(shiftId: string): string[] {
  return [`/shifts/${shiftId}`, adminShiftHref(shiftId)];
}

/**
 * Delete every notification whose deep link points at one of the given shifts.
 * Call this whenever a shift is deleted so no dangling "Shift not found"
 * notifications are left behind. Accepts an optional transaction client so it
 * can run inside the same transaction as the shift deletion.
 *
 * Matches the exact deep links produced by `shiftActionUrls` (`/shifts/{id}`,
 * `/admin/shifts/{id}`). A future notification type that appends a query string
 * or fragment (e.g. `/shifts/{id}?tab=details`) would not be matched unless this
 * helper is extended — all current shift notifications store the bare path.
 */
export async function deleteNotificationsForDeletedShifts(
  shiftIds: string[],
  client: Prisma.TransactionClient = prisma
): Promise<{ count: number }> {
  if (shiftIds.length === 0) return { count: 0 };
  return client.notification.deleteMany({
    where: {
      actionUrl: { in: shiftIds.flatMap(shiftActionUrls) },
    },
  });
}
