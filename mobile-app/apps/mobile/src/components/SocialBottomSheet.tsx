import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";
import { hapticTick } from "../services/haptics";

export interface SocialBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  /** Rasio tinggi maksimum terhadap layar (default 0.86). */
  maxHeightRatio?: number;
  /** Bungkus isi dalam ScrollView (default true). Matikan bila isi punya list sendiri. */
  scrollable?: boolean;
  keyboardAware?: boolean;
  children: React.ReactNode;
}

const CLOSE_MS = 200;

/**
 * Bottom sheet bergaya Instagram/Threads: backdrop memudar terpisah dari sheet,
 * sheet naik dengan spring, handle dapat diseret untuk menutup, dan animasi keluar
 * selesai sebelum Modal dilepas. Hanya memakai Animated bawaan React Native.
 */
export function SocialBottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  headerRight,
  maxHeightRatio = 0.86,
  scrollable = true,
  keyboardAware = false,
  children,
}: SocialBottomSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const reduceMotionRef = useRef(false);
  const backdrop = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(winH)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) reduceMotionRef.current = v;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      dragY.setValue(0);
      translateY.setValue(winH);
      backdrop.setValue(0);
      const reduce = reduceMotionRef.current;
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: reduce ? 0 : 180,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        reduce
          ? Animated.timing(translateY, { toValue: 0, duration: 0, useNativeDriver: true })
          : Animated.spring(translateY, {
              toValue: 0,
              damping: 26,
              stiffness: 300,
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
      Animated.timing(translateY, {
        toValue: winH,
        duration: CLOSE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setMounted(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Escape menutup sheet di pratinjau web
  useEffect(() => {
    if (Platform.OS !== "web" || !visible) return;
    const g = globalThis as unknown as {
      addEventListener?: (t: string, cb: (e: { key?: string }) => void) => void;
      removeEventListener?: (t: string, cb: (e: { key?: string }) => void) => void;
    };
    const onKey = (e: { key?: string }) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    g.addEventListener?.("keydown", onKey);
    return () => g.removeEventListener?.("keydown", onKey);
  }, [visible]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 4,
        onPanResponderMove: (_e, g) => {
          dragY.setValue(Math.max(0, g.dy));
        },
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 85 || g.vy > 0.65) {
            hapticTick();
            onCloseRef.current();
            return;
          }
          Animated.spring(dragY, {
            toValue: 0,
            damping: 24,
            stiffness: 320,
            mass: 0.8,
            useNativeDriver: true,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dragY],
  );

  const handleClose = useCallback(() => onCloseRef.current(), []);

  if (!mounted) return null;

  const maxHeight = Math.round(winH * maxHeightRatio);
  const sheetTranslate = Animated.add(translateY, dragY);

  const header =
    title || headerRight ? (
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={styles.headerText}>
          {title ? (
            <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {headerRight}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup"
          onPress={handleClose}
          hitSlop={6}
          style={({ pressed }) => [
            styles.closeBtn,
            { backgroundColor: pressed ? colors.surfaceSelected : colors.surface },
          ]}
        >
          <X size={18} color={colors.foreground} strokeWidth={2.2} />
        </Pressable>
      </View>
    ) : null;

  const body = scrollable ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={{ flexShrink: 1, paddingBottom: Math.max(insets.bottom, 12) }}>{children}</View>
  );

  const sheet = (
    <Animated.View
      accessibilityViewIsModal
      style={[
        styles.sheet,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          maxHeight,
          transform: [{ translateY: sheetTranslate }],
        },
      ]}
    >
      <View {...panResponder.panHandlers} style={styles.handleZone}>
        <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
      </View>
      {header}
      {body}
    </Animated.View>
  );

  return (
    <Modal
      transparent
      animationType="none"
      statusBarTranslucent
      visible
      onRequestClose={handleClose}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup panel"
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
        />
      </Animated.View>
      {keyboardAware ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.sheetHost}
          pointerEvents="box-none"
        >
          {sheet}
        </KeyboardAvoidingView>
      ) : (
        <View style={styles.sheetHost} pointerEvents="box-none">
          {sheet}
        </View>
      )}
    </Modal>
  );
}

export interface SocialActionItem {
  id: string;
  label: string;
  subtitle?: string;
  icon?: React.ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

/** Menu konteks bergaya Instagram/Threads: grup baris dalam nampan membulat. */
export function SocialActionSheet({
  visible,
  onClose,
  headerTitle,
  headerSubtitle,
  groups,
}: {
  visible: boolean;
  onClose: () => void;
  headerTitle?: string;
  headerSubtitle?: string;
  groups: SocialActionItem[][];
}) {
  const { colors } = useTheme();
  return (
    <SocialBottomSheet
      visible={visible}
      onClose={onClose}
      title={headerTitle}
      subtitle={headerSubtitle}
      maxHeightRatio={0.8}
    >
      <View style={styles.actionBody}>
        {groups
          .filter((g) => g.length > 0)
          .map((group, gi) => (
            <View
              key={`g-${gi}`}
              style={[styles.tray, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              {group.map((item, idx) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  accessibilityState={{ disabled: Boolean(item.disabled) }}
                  disabled={item.disabled}
                  onPress={() => {
                    hapticTick();
                    item.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.actionRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.border,
                    },
                    pressed && { backgroundColor: colors.surfaceSelected },
                    item.disabled && { opacity: 0.45 },
                  ]}
                >
                  <View style={styles.actionText}>
                    <Text
                      style={[
                        styles.actionLabel,
                        { color: item.destructive ? colors.destructiveText : colors.foreground },
                      ]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    {item.subtitle ? (
                      <Text
                        style={[styles.actionSub, { color: colors.mutedForeground }]}
                        numberOfLines={2}
                      >
                        {item.subtitle}
                      </Text>
                    ) : null}
                  </View>
                  {item.icon}
                </Pressable>
              ))}
            </View>
          ))}
      </View>
    </SocialBottomSheet>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: "rgba(8, 10, 14, 0.52)",
    ...(Platform.OS === "web"
      ? ({
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
        } as unknown as object)
      : {}),
  },
  sheetHost: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 16,
  },
  handleZone: { height: 26, alignItems: "center", justifyContent: "center" },
  handle: { width: 36, height: 4, borderRadius: 2 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontFamily: FONTS.displayBold, fontSize: TYPOGRAPHY.h2Size },
  subtitle: { fontFamily: FONTS.body, fontSize: TYPOGRAPHY.metaSize, marginTop: 1 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBody: { padding: 14, gap: 10 },
  tray: { borderRadius: RADIUS.panel, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  actionRow: {
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  actionText: { flex: 1, minWidth: 0 },
  actionLabel: { fontFamily: FONTS.bodySemi, fontSize: 15 },
  actionSub: { fontFamily: FONTS.body, fontSize: 12, marginTop: 2 },
});
