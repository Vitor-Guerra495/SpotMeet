import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons, type IoniconsIconName } from '@react-native-vector-icons/ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { closeToast, registerToastHost, ToastPayload, ToastVariant } from '../../utils/toast';

/** How long a notification stays on screen before sliding out. */
const VISIBLE_MS = 3500;
/** A drag longer than this (in points) to the side closes the notification; up, half of it. */
const SWIPE_TO_CLOSE = 60;
/** Movement smaller than this is a tap. */
const TAP_SLOP = 8;

const ICONS: Record<ToastVariant, IoniconsIconName> = {
  success: 'checkmark-circle',
  error: 'close-circle',
  warning: 'alert-circle',
  info: 'information-circle',
};

/**
 * Top notification layer for the root screen or a visible native modal.
 * Only the card takes touches: a tap or a drag up or to the side closes it, and the rest of the screen keeps working.
 */
export default function ToastHost({ active = true }: { active?: boolean }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [toast, setToast] = useState<ToastPayload | null>(null);
  const translateY = useRef(new Animated.Value(-160)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastVersion = useRef(0);
  // Id of the toast on screen, 0 once it starts to leave.
  const shownId = useRef(0);

  // side is where a sideways drag sends the card; without it, the card slides up.
  const hide = useCallback((side = 0) => {
    const version = toastVersion.current;
    shownId.current = 0;
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    Animated.parallel([
      side
        ? Animated.timing(translateX, { toValue: side, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: true })
        : Animated.timing(translateY, { toValue: -160, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished && version === toastVersion.current) setToast(null);
    });
  }, [opacity, translateX, translateY]);

  const startTimer = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => hide(), VISIBLE_MS);
  }, [hide]);

  const pan = useMemo(() => {
    const settle = () => {
      Animated.parallel([
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, useNativeDriver: true }),
      ]).start();
      startTimer();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // While the finger is on the card, it does not leave by itself.
      onPanResponderGrant: () => {
        if (hideTimer.current) {
          clearTimeout(hideTimer.current);
          hideTimer.current = null;
        }
      },
      onPanResponderMove: (_, { dx, dy }) => {
        if (Math.abs(dx) > Math.abs(dy)) {
          translateX.setValue(dx);
          translateY.setValue(0);
        } else {
          translateX.setValue(0);
          translateY.setValue(Math.min(dy, 0));
        }
      },
      onPanResponderRelease: (_, { dx, dy }) => {
        const id = shownId.current;
        if (Math.abs(dx) > SWIPE_TO_CLOSE && Math.abs(dx) > Math.abs(dy)) hide(dx > 0 ? width : -width);
        else if (dy < -SWIPE_TO_CLOSE / 2 || (Math.abs(dx) < TAP_SLOP && Math.abs(dy) < TAP_SLOP)) hide();
        else { settle(); return; }
        closeToast(id);
      },
      onPanResponderTerminate: settle,
    });
  }, [hide, startTimer, translateX, translateY, width]);

  useEffect(() => {
    if (!active) { setToast(null); return; }
    const unregister = registerToastHost((next) => {
      toastVersion.current += 1;
      if (hideTimer.current) clearTimeout(hideTimer.current);
      shownId.current = next.id;
      setToast(next);
      translateY.setValue(-160);
      translateX.setValue(0);
      opacity.setValue(0);
      Animated.parallel([
        Animated.timing(translateY, { toValue: 0, duration: 240, easing: Easing.out(Easing.back(1.2)), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      ]).start();
      hideTimer.current = setTimeout(() => hide(), VISIBLE_MS);
    }, (id) => { if (id === shownId.current) hide(); });

    return () => {
      toastVersion.current += 1;
      unregister();
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [active, hide, opacity, translateX, translateY]);

  if (!active || !toast) return null;

  const accent =
    toast.variant === 'success' ? colors.success
    : toast.variant === 'error' ? colors.danger
    : toast.variant === 'warning' ? '#FFB300'
    : colors.primary;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        { top: insets.top + 12, opacity, transform: [{ translateY }, { translateX }] },
      ]}
    >
      <View
        {...pan.panHandlers}
        accessible
        accessibilityLiveRegion="polite"
        accessibilityHint="Toque ou arraste para cima ou para o lado para fechar."
        accessibilityActions={[{ name: 'activate', label: 'Fechar' }]}
        onAccessibilityAction={() => hide()}
        style={[styles.toast, { backgroundColor: colors.card, borderColor: accent }]}
      >
        {/* SpotMeet identity: accent stripe + variant icon. The text is not selectable, so a mouse drag on the web moves the card. */}
        <View style={[styles.stripe, { backgroundColor: accent }]} />
        <Ionicons name={ICONS[toast.variant]} size={20} color={accent} style={styles.icon} />

        <View style={styles.textBlock}>
          <Text selectable={false} style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {toast.title}
          </Text>
          {toast.message ? (
            <Text selectable={false} style={[styles.message, { color: colors.subtext }]} numberOfLines={4}>
              {toast.message}
            </Text>
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    zIndex: 9999,
    elevation: 9999,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingRight: 14,
    overflow: 'hidden',
    maxWidth: 700,
    width: '100%',
    alignSelf: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  stripe: {
    width: 4,
    alignSelf: 'stretch',
    marginRight: 10,
  },
  icon: {
    marginRight: 10,
  },
  textBlock: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  message: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
});
