import { useCallback, useEffect, useRef, type ReactElement } from "react";
import { BackHandler, Linking, StyleSheet } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { Palette } from "@/constants/theme";

/**
 * The page listens for Escape to leave its fullscreen, which is how the
 * Android back button gets out of it.
 */
const LEAVE_FULLSCREEN = `window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true;`;

/**
 * The Everybody Eats, Served player: the web page at /embed/year-in-review in a
 * WebView, opened with the app's bearer token.
 *
 * A web view has no fullscreen of its own, so the page's fullscreen button
 * fills the page and posts `{ type: "served-fullscreen", expanded }` (see
 * `tellApp` in the web player). `onFullscreenChange` passes that on, for the
 * screen to give the web view the whole display.
 *
 * This is the only file that imports react-native-webview. Never import it
 * directly: go through `load-year-in-review-player.ts`, which only loads it
 * when the native module is in the binary, so older installs taking an
 * over-the-air update don't crash on import.
 */
export function YearInReviewPlayer({
  uri,
  token,
  onLoadFailed,
  onFullscreenChange,
  renderLoading,
}: {
  uri: string;
  token: string;
  onLoadFailed: () => void;
  onFullscreenChange: (expanded: boolean) => void;
  renderLoading: () => ReactElement;
}) {
  const webview = useRef<WebView>(null);
  const expanded = useRef(false);

  const setExpanded = useCallback(
    (value: boolean) => {
      expanded.current = value;
      onFullscreenChange(value);
    },
    [onFullscreenChange]
  );

  const onMessage = useCallback(
    ({ nativeEvent }: WebViewMessageEvent) => {
      try {
        const message: unknown = JSON.parse(nativeEvent.data);
        if (
          typeof message === "object" &&
          message !== null &&
          "type" in message &&
          message.type === "served-fullscreen"
        ) {
          setExpanded("expanded" in message && message.expanded === true);
        }
      } catch {
        // Not one of ours.
      }
    },
    [setExpanded]
  );

  // A page that loads afresh always starts small.
  const onLoadStart = useCallback(() => setExpanded(false), [setExpanded]);

  // Android's back button leaves fullscreen first, then the screen.
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!expanded.current) return false;
      webview.current?.injectJavaScript(LEAVE_FULLSCREEN);
      return true;
    });
    return () => subscription.remove();
  }, []);

  // Stay on the video page; anything else opens in the browser.
  const onShouldStartLoadWithRequest = useCallback(
    ({ url }: { url: string }) => {
      if (url.startsWith(uri) || url === "about:blank") return true;
      Linking.openURL(url);
      return false;
    },
    [uri]
  );

  return (
    <WebView
      ref={webview}
      source={{ uri, headers: { Authorization: `Bearer ${token}` } }}
      style={styles.webview}
      containerStyle={styles.webview}
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      onError={onLoadFailed}
      onHttpError={onLoadFailed}
      onLoadStart={onLoadStart}
      onMessage={onMessage}
      startInLoadingState
      renderLoading={renderLoading}
      allowsInlineMediaPlayback
      allowsBackForwardNavigationGestures={false}
      setSupportMultipleWindows={false}
      overScrollMode="never"
      scrollEnabled={false}
      testID="year-in-review-webview"
    />
  );
}

const styles = StyleSheet.create({
  webview: { flex: 1, backgroundColor: Palette.forest700 },
});
