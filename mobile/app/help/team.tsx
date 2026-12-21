import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ReAnimated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
} from "react-native-reanimated";

import { FloatingHeader, useFloatingHeader } from "@/components/ui/floating-header";
import { ScreenHeader } from "@/components/ui/screen-header";
import { EmptyState, ErrorState } from "@/components/ui/state-view";
import { Brand, Colors, FontFamily, MaxFontScale, Palette } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { clearTeamUnreadCount } from "@/hooks/use-team-unread";
import { loadErrorKind } from "@/lib/load-error";
import { queryClient } from "@/lib/query-client";
import {
  fetchTeamThread,
  markTeamThreadRead,
  sendTeamMessage,
  type HoursStatus,
  type TeamMessage,
} from "@/lib/messages";

const FLOATING_BAR_HEIGHT = 60;
const REFRESH_ON_FOCUS_INTERVAL_MS = 15000;

type PaperTint = {
  paper: string;
  ink: string;
  inkSoft: string;
  rule: string;
  accent: string;
  eyebrow: string;
};

function usePaperTint(
  isDark: boolean,
  colors: (typeof Colors)["light"]
): PaperTint {
  return {
    paper: colors.background,
    ink: isDark ? colors.text : Brand.green,
    inkSoft: colors.textSecondary,
    rule: isDark ? "rgba(253,248,239,0.14)" : "rgba(29,83,55,0.15)",
    accent: Brand.accent,
    eyebrow: colors.tint,
  };
}

/* ─── Bubble ────────────────────────────────────────────────── */

const Bubble = React.memo(function Bubble({
  item,
  isFirstInGroup,
  colors,
  isDark,
  paperTint,
}: {
  item: TeamMessage;
  isFirstInGroup: boolean;
  colors: (typeof Colors)["light"];
  isDark: boolean;
  paperTint: PaperTint;
}) {
  const isAdmin = item.senderRole === "ADMIN";
  const senderName =
    [item.sender.firstName, item.sender.lastName].filter(Boolean).join(" ") ||
    item.sender.name ||
    "";

  if (!isAdmin) {
    return (
      <View
        style={[
          styles.row,
          styles.rowEnd,
          { marginTop: isFirstInGroup ? 18 : 4 },
        ]}
      >
        <View style={[styles.userBubble, { backgroundColor: Brand.green }]}>
          <Text style={styles.userBubbleText}>{item.body}</Text>
        </View>
      </View>
    );
  }

  const avatarInitial = (
    item.sender.firstName?.charAt(0) ||
    item.sender.name?.charAt(0) ||
    "·"
  ).toUpperCase();

  return (
    <View style={[styles.assistantBlock, { marginTop: isFirstInGroup ? 24 : 8 }]}>
      {isFirstInGroup && (
        <View style={styles.assistantMeta}>
          {item.sender.profilePhotoUrl ? (
            <Image
              source={{ uri: item.sender.profilePhotoUrl }}
              style={styles.adminAvatar}
            />
          ) : (
            <View
              style={[
                styles.adminAvatar,
                styles.adminAvatarFallback,
                {
                  backgroundColor: isDark ? Brand.greenDark : Brand.greenLight,
                },
              ]}
            >
              <Text
                style={[
                  styles.adminAvatarInitial,
                  { color: isDark ? Brand.greenLight : Brand.green },
                ]}
              >
                {avatarInitial}
              </Text>
            </View>
          )}
          <Text
            style={[styles.assistantMetaLabel, { color: paperTint.eyebrow }]}
            maxFontSizeMultiplier={MaxFontScale.compact}
          >
            {senderName ? senderName.toUpperCase() : "EE TEAM"} · TEAM
          </Text>
          <Text style={[styles.timeLabel, { color: paperTint.inkSoft }]}>
            {formatTime(item.createdAt)}
          </Text>
        </View>
      )}
      <View style={styles.assistantBody}>
        <Text style={[styles.assistantBubbleText, { color: colors.text }]}>
          {item.body}
        </Text>
      </View>
    </View>
  );
});

/* ─── Screen ────────────────────────────────────────────────── */

export default function TeamThreadScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const isDark = colorScheme === "dark";
  const insets = useSafeAreaInsets();
  const header = useFloatingHeader();
  const paperTint = usePaperTint(isDark, colors);

  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [hours, setHours] = useState<HoursStatus | null>(null);
  const [loading, setLoading] = useState(true);
  // A failed load with nothing on screen yet gets a retry; a failed poll
  // keeps the thread already shown.
  const [loadError, setLoadError] = useState<unknown>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [composerHeight, setComposerHeight] = useState(FLOATING_BAR_HEIGHT);
  const [hintHeight, setHintHeight] = useState(0);
  const flatListRef = useRef<FlatList<TeamMessage>>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async (markRead: boolean = true) => {
    try {
      const data = await fetchTeamThread();
      setMessages(data.messages);
      setHours(data.hours);
      setLoadError(null);
      if (markRead && data.thread.unread) {
        markTeamThreadRead()
          .then(() => clearTeamUnreadCount(queryClient))
          .catch(() => {});
      } else if (markRead) {
        clearTeamUnreadCount(queryClient);
      }
    } catch (err) {
      console.warn("[help/team] refresh failed", err);
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load on focus (which includes the first mount), then poll while focused.
  // `active` stops a poll that is mid-request when the screen loses focus
  // from scheduling the next one: clearing the timer alone missed that case
  // and left the poll running for the rest of the session, one more loop
  // per visit, each re-downloading the thread.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void refresh();
      const tick = () => {
        if (!active) return;
        pollTimerRef.current = setTimeout(() => {
          void refresh(false).finally(tick);
        }, REFRESH_ON_FOCUS_INTERVAL_MS);
      };
      tick();
      return () => {
        active = false;
        if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      };
    }, [refresh])
  );

  const send = useCallback(async () => {
    const body = input.trim();
    if (!body || sending) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSending(true);
    setInput("");
    try {
      const { message } = await sendTeamMessage(body);
      setMessages((prev) => [...prev, message]);
      requestAnimationFrame(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      });
    } catch (err) {
      setInput(body);
      console.warn("[help/team] send failed", err);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSending(false);
    }
  }, [input, sending]);

  const renderMessage = useCallback(
    ({ item, index }: { item: TeamMessage; index: number }) => {
      const prev = messages[index - 1];
      return (
        <Bubble
          item={item}
          isFirstInGroup={
            !prev ||
            prev.senderRole !== item.senderRole ||
            new Date(item.createdAt).getTime() -
              new Date(prev.createdAt).getTime() >
              5 * 60 * 1000
          }
          colors={colors}
          isDark={isDark}
          paperTint={paperTint}
        />
      );
    },
    [messages, colors, isDark, paperTint]
  );

  const floatingBottom = insets.bottom + 8;
  /* Lift the absolute composer above the keyboard on both platforms —
     padding-based KeyboardAvoidingView can't move an absolute child, and on
     Android the edge-to-edge window (Expo SDK 55+) no longer resizes for the
     keyboard, so nothing rides up on its own. */
  const keyboard = useAnimatedKeyboard();
  const keyboardLift = useAnimatedStyle(() => ({
    transform: [
      { translateY: -Math.max(keyboard.height.value - insets.bottom, 0) },
    ],
  }));
  /* KeyboardAvoidingView pads only on iOS; on Android an animated spacer
     shrinks the message list in step with the IME instead. */
  const listKeyboardSpacer = useAnimatedStyle(() => ({
    height:
      Platform.OS === "android"
        ? Math.max(keyboard.height.value - insets.bottom, 0)
        : 0,
  }));

  const useNativeGlass = isLiquidGlassAvailable();
  const sendBtnInactive = isDark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.06)";
  const hasInput = input.trim().length > 0 && !sending;

  const composerInner = (
    <>
      <View style={styles.glassInputField}>
        <TextInput
          style={[
            styles.glassInputText,
            { color: colors.text, fontFamily: FontFamily.regular },
          ]}
          value={input}
          onChangeText={setInput}
          placeholder="Message the team…"
          placeholderTextColor={colors.textSecondary}
          multiline
          maxLength={4000}
          returnKeyType="default"
          editable={!sending}
          accessibilityLabel="Message input"
        />
      </View>
      <Pressable
        onPress={send}
        disabled={!hasInput}
        hitSlop={2}
        android_ripple={{ color: "rgba(253,248,239,0.22)", borderless: true, radius: 22 }}
        style={({ pressed }) => [
          styles.glassSendBtn,
          {
            backgroundColor: hasInput ? Brand.green : sendBtnInactive,
            transform: [{ scale: pressed && hasInput ? 0.9 : 1 }],
          },
        ]}
        accessibilityLabel="Send message"
        accessibilityRole="button"
      >
        {sending ? (
          <ActivityIndicator
            color={hasInput ? Palette.cream50 : colors.textSecondary}
          />
        ) : (
          <Ionicons
            name="arrow-up"
            size={18}
            color={hasInput ? Palette.cream50 : colors.textSecondary}
          />
        )}
      </Pressable>
    </>
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={0}
      style={[styles.container, { backgroundColor: paperTint.paper }]}
    >
      <FloatingHeader header={header}>
        <ScreenHeader
          tint={paperTint.eyebrow}
          borderColor={paperTint.rule}
          bordered={!header.floats}
          style={styles.header}
          center={
            <>
              <Text
                style={[styles.headerTitle, { color: paperTint.eyebrow }]}
                accessibilityRole="header"
                accessibilityLabel="EE Team"
              >
                EE TEAM
              </Text>
              <Text
                style={[styles.headerSubtitle, { color: paperTint.inkSoft }]}
                numberOfLines={1}
              >
                {hoursSubtitle(hours)}
              </Text>
            </>
          }
        />
      </FloatingHeader>

      {/* Messages */}
      {loading ? (
        <View style={[styles.loadingState, { paddingTop: header.inset }]}>
          <ActivityIndicator color={paperTint.eyebrow} />
        </View>
      ) : messages.length === 0 && loadError ? (
        <ErrorState
          kind={loadErrorKind(loadError) === "offline" ? "offline" : "error"}
          title={loadErrorKind(loadError) === "offline" ? undefined : "Couldn't load your messages"}
          onRetry={() => {
            setLoading(true);
            void refresh();
          }}
          style={[styles.stateInset, { paddingTop: header.inset }]}
        />
      ) : messages.length === 0 ? (
        <EmptyState
          emoji="💬"
          title="Say kia ora to the team"
          body="Tell us what's up: running late, swapping a shift, a question, anything. We'll get back as soon as we can."
          style={[styles.stateInset, { paddingTop: header.inset }]}
        />
      ) : !header.ready ? null : (
        <FlatList
          {...header.scrollProps}
          ref={flatListRef}
          data={messages}
          renderItem={renderMessage}
          keyExtractor={(m) => m.id}
          contentContainerStyle={[
            styles.messageList,
            {
              paddingBottom:
                composerHeight +
                floatingBottom +
                16 +
                (hours && !hours.isOpenNow ? hintHeight + 12 : 0),
            },
          ]}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            requestAnimationFrame(() => {
              flatListRef.current?.scrollToEnd({ animated: false });
            });
          }}
          // The list also needs to pin to the bottom once its own viewport is
          // measured — on first mount onContentSizeChange can fire before the
          // FlatList has a height, leaving the initial scrollToEnd short.
          onLayout={() => {
            requestAnimationFrame(() => {
              flatListRef.current?.scrollToEnd({ animated: false });
            });
          }}
        />
      )}

      {/* Android: keeps the list clear of the keyboard (KAV is iOS-only) */}
      <ReAnimated.View style={listKeyboardSpacer} pointerEvents="none" />

      {/* Off-hours hint */}
      {hours && !hours.isOpenNow && (
        <View
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && Math.abs(h - hintHeight) > 0.5) setHintHeight(h);
          }}
          style={[
            styles.offHoursHint,
            {
              bottom: floatingBottom + composerHeight + 12,
              backgroundColor: colors.surfaceSoft,
              borderColor: paperTint.rule,
            },
          ]}
          pointerEvents="none"
        >
          <Text style={[styles.offHoursText, { color: paperTint.inkSoft }]}>
            {hours.nextOpenLabel
              ? `Team is offline · ${hours.nextOpenLabel.toLowerCase()}`
              : "Team is offline · we'll reply when we're around"}
          </Text>
        </View>
      )}

      {/* Composer */}
      <ReAnimated.View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && Math.abs(h - composerHeight) > 0.5) {
            setComposerHeight(h);
          }
        }}
        style={[
          styles.floatingWrap,
          { bottom: floatingBottom },
          keyboardLift,
          Platform.OS === "ios" && {
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: isDark ? 0.3 : 0.1,
            shadowRadius: 16,
          },
          Platform.OS === "android" && { elevation: 8 },
        ]}
      >
        {useNativeGlass ? (
          <GlassView glassEffectStyle="regular" style={styles.glassBar}>
            {composerInner}
          </GlassView>
        ) : (
          <View style={[styles.glassBar, styles.glassBarFallback]}>
            <BlurView
              intensity={isDark ? 60 : 80}
              tint={isDark ? "dark" : "light"}
              style={[StyleSheet.absoluteFill, { borderRadius: 22 }]}
            />
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: isDark
                    ? "rgba(40,44,52,0.55)"
                    : "rgba(253,248,239,0.80)",
                  borderColor: paperTint.rule,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderRadius: 22,
                },
              ]}
            />
            {composerInner}
          </View>
        )}
      </ReAnimated.View>
    </KeyboardAvoidingView>
  );
}

/* ─── Helpers ───────────────────────────────────────────────── */

function formatTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function hoursSubtitle(hours: HoursStatus | null): string {
  if (!hours) return "We reply during opening hours";
  if (hours.isOpenNow) return "Online · usually replies quickly";
  return hours.nextOpenLabel ?? "Currently offline";
}

/* ─── Styles ────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  container: { flex: 1 },
  // Keeps the editorial header's original breathing room under the status bar.
  header: { paddingBottom: 10 },
  headerTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    letterSpacing: 2.2,
  },
  headerSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    marginTop: 2,
  },
  loadingState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stateInset: { paddingBottom: FLOATING_BAR_HEIGHT * 2 },
  messageList: {
    paddingHorizontal: 22,
    paddingTop: 12,
  },
  row: { flexDirection: "row" },
  rowEnd: { justifyContent: "flex-end" },
  userBubble: {
    maxWidth: "80%",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 20,
    borderBottomRightRadius: 6,
  },
  userBubbleText: {
    color: Palette.cream50,
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 22,
  },
  assistantBlock: { flexDirection: "column" },
  assistantMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 6,
  },
  adminAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  adminAvatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  adminAvatarInitial: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  assistantMetaLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    letterSpacing: 1.6,
  },
  timeLabel: {
    fontFamily: FontFamily.regular,
    fontSize: 11,
    marginLeft: "auto",
  },
  assistantBody: {
    paddingLeft: 32,
    paddingRight: 8,
  },
  assistantBubbleText: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 23,
  },
  offHoursHint: {
    position: "absolute",
    left: 22,
    right: 22,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    zIndex: 5,
  },
  offHoursText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    letterSpacing: 0.2,
  },
  floatingWrap: {
    position: "absolute",
    left: 14,
    right: 14,
    zIndex: 10,
  },
  glassBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    borderRadius: 22,
    padding: 6,
    gap: 6,
  },
  glassBarFallback: { overflow: "hidden" },
  glassInputField: {
    flex: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === "ios" ? 10 : 6,
    minHeight: 40,
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  glassInputText: {
    fontSize: 16,
    lineHeight: 20,
    maxHeight: 120,
    paddingTop: 0,
    paddingBottom: 0,
    textAlignVertical: "center",
  },
  glassSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
});
