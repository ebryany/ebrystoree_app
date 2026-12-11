import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { hapticTick } from "../services/haptics";

const CLOSE_MS = 190;

/**
 * Drawer samping yang benar-benar meluncur dari tepi layar (bukan sekadar fade),
 * dapat ditutup dengan menggeser ke arah tepi asalnya, menghormati safe area,
 * dan menyelesaikan animasi keluar sebelum Modal dilepas.
 */
export function SideDrawer({
  visible,
  onClose,
  side = "left",
  maxWidth = 324,
  backgroundColor,
  glass = false,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  side?: "left" | "right";
  maxWidth?: number;
  backgroundColor?: string;
  glass?: boolean;
  children: React.ReactNode;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const effectiveWinW = Platform.OS === "web" ? Math.min(winW, 430) : winW;
  const drawerW = Math.min(maxWidth, Math.round(effectiveWinW * 0.84));
  const dir = side === "left" ? -1 : 1;
  const [mounted, setMounted] = useState(visible);
  const reduceRef = useRef(false);
  const backdrop = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(dir * drawerW)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) reduceRef.current = v;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      drag.setValue(0);
      slide.setValue(dir * drawerW);
      backdrop.setValue(0);
      const reduce = reduceRef.current;
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: reduce ? 0 : 180,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        reduce
          ? Animated.timing(slide, { toValue: 0, duration: 0, useNativeDriver: true })
          : Animated.spring(slide, {
              toValue: 0,
              damping: 28,
              stiffness: 320,
              mass: 0.9,
              useNativeDriver: true,
            }),
      ]).start();
      return;
    }
    if (!mounted) return;
    Animated.parallel([
      Animated.timing(backdrop, {
        toValue: 0,
        duration: CLOSE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.timing(slide, {
        toValue: dir * drawerW,
        duration: CLOSE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setMounted(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) =>
          Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4 && g.dx * dir > 0,
        onPanResponderMove: (_e, g) => {
          const v = g.dx * dir;
          drag.setValue(v > 0 ? dir * v : 0);
        },
        onPanResponderRelease: (_e, g) => {
          const v = g.dx * dir;
          if (v > drawerW * 0.3 || g.vx * dir > 0.6) {
            hapticTick();
            onCloseRef.current();
            return;
          }
          Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dir, drag, drawerW],
  );

  const handleClose = useCallback(() => onCloseRef.current(), []);

  if (!mounted) return null;

  return (
    <Modal transparent animationType="none" statusBarTranslucent visible onRequestClose={handleClose}>
      <View style={[styles.root, side === "right" && styles.rootRight]}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.backdrop,
            Platform.OS === "web"
              ? ({
                  backdropFilter: "blur(6px)",
                  WebkitBackdropFilter: "blur(6px)",
                } as any)
              : null,
            { opacity: backdrop },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup menu"
            style={StyleSheet.absoluteFill}
            onPress={handleClose}
          />
        </Animated.View>
        <Animated.View
          {...pan.panHandlers}
          accessibilityViewIsModal
          style={[
            styles.panel,
            glass ? iosGlassStyle(isDark, "drawer") : { backgroundColor: backgroundColor ?? colors.terasCanvas },
            {
              width: drawerW,
              borderColor: colors.border,
              paddingTop: Math.max(insets.top, Platform.OS === "android" ? 24 : 0),
              paddingBottom: insets.bottom,
              transform: [{ translateX: Animated.add(slide, drag) }],
            },
            side === "left" ? styles.panelLeft : styles.panelRight,
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row" },
  rootRight: { justifyContent: "flex-end" },
  backdrop: { backgroundColor: "rgba(10,12,16,0.42)" },
  panel: { height: "100%", overflow: "hidden" },
  panelLeft: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderTopRightRadius: 26,
    borderBottomRightRadius: 26,
  },
  panelRight: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: 26,
    borderBottomLeftRadius: 26,
  },
});
