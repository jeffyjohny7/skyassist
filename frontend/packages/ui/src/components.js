import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { canvasGradient, colors, flightStatus, font, radius, shadow, space, type } from './tokens';

/** Text with the Inter scale. `tabular` keeps digits the same width (times, prices, countdowns). */
export function Txt({ variant = 'body', color = colors.ink, tabular, style, ...rest }) {
  return <Text {...rest} style={[type[variant], { color }, tabular && { fontVariant: ['tabular-nums'] }, style]} />;
}

/** The soft mist -> blush canvas behind every screen. Content is centred and width-capped on big screens. */
export function Canvas({ children }) {
  return (
    <LinearGradient colors={canvasGradient.colors} locations={canvasGradient.locations} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={{ flex: 1 }}>
      {children}
    </LinearGradient>
  );
}

export function Screen({ children, maxWidth = 560, scroll = true, contentStyle }) {
  const inner = <View style={[styles.screenInner, { maxWidth }, contentStyle]}>{children}</View>;
  if (!scroll) return <View style={{ flex: 1 }}>{inner}</View>;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
      {inner}
    </ScrollView>
  );
}

/** White "glass" card. tone="sky" gives the pale-blue header strip used for flight cards. */
export function Card({ children, style, padded = true, tone }) {
  return (
    <View style={[styles.card, padded && { padding: space(4) }, tone === 'sky' && { backgroundColor: colors.skySoft }, style]}>
      {children}
    </View>
  );
}

const BUTTON = {
  primary: { bg: colors.ink, fg: colors.onInk },
  secondary: { bg: colors.muted, fg: colors.ink },
  accent: { bg: colors.accent, fg: colors.onInk },
  ghost: { bg: 'transparent', fg: colors.ink },
};

export function Button({ label, onPress, variant = 'primary', icon, loading, disabled, small, style, accessibilityLabel }) {
  const c = BUTTON[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: c.bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={c.fg} size="small" /> : (
        <>
          {icon ? <Ionicons name={icon} size={small ? 15 : 17} color={c.fg} /> : null}
          <Txt variant={small ? 'caption' : 'bodyStrong'} color={c.fg} tabular>{label}</Txt>
        </>
      )}
    </Pressable>
  );
}

const CHIP = {
  success: [colors.successSoft, colors.successInk],
  accent: [colors.accentSoft, colors.accentInk],
  sky: [colors.sky, colors.skyInk],
  danger: [colors.dangerSoft, colors.dangerInk],
  warning: [colors.warningSoft, colors.warningInk],
  muted: [colors.muted, colors.inkSoft],
  ink: [colors.ink, colors.onInk],
};

export function Chip({ label, tone = 'muted', icon, style }) {
  const [bg, fg] = CHIP[tone];
  return (
    <View style={[styles.chip, { backgroundColor: bg }, style]}>
      {icon ? <Ionicons name={icon} size={12} color={fg} /> : null}
      <Txt variant="micro" color={fg} tabular>{label}</Txt>
    </View>
  );
}

export function FlightStatusChip({ status, delayMinutes = 0 }) {
  const s = flightStatus[status] ?? flightStatus.ON_TIME;
  const label = status === 'DELAYED' && delayMinutes ? `Delayed ${formatDuration(delayMinutes)}` : s.label;
  return <Chip tone={s.tone} label={label} />;
}

export function Field({ label, style, small, ...input }) {
  return (
    <View style={style}>
      {label ? <Txt variant="caption" color={colors.inkSoft} style={{ marginBottom: space(1.5) }}>{label}</Txt> : null}
      <TextInput
        placeholderTextColor={colors.inkFaint}
        autoCorrect={false}
        {...input}
        style={[styles.field, small && styles.fieldSmall, Platform.OS === 'web' && { outlineStyle: 'none' }]}
      />
    </View>
  );
}

export function SectionHeader({ title, action, onAction }) {
  return (
    <View style={styles.section}>
      <Txt variant="heading">{title}</Txt>
      {action ? <Pressable onPress={onAction} hitSlop={8}><Txt variant="caption" color={colors.inkSoft}>{action}</Txt></Pressable> : null}
    </View>
  );
}

/** Pulsing dot: green = live, amber = connecting, grey = offline. */
export function LiveDot({ status }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (status !== 'online') return undefined;
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [status, pulse]);
  const color = { online: colors.success, connecting: colors.warning }[status] ?? colors.inkFaint;
  return (
    <View style={{ width: 10, height: 10, alignItems: 'center', justifyContent: 'center' }}>
      {status === 'online' ? (
        <Animated.View style={{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: color,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }] }} />
      ) : null}
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

export function EmptyState({ icon = 'sparkles-outline', title, body }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><Ionicons name={icon} size={18} color={colors.inkSoft} /></View>
      <Txt variant="bodyStrong" style={{ textAlign: 'center' }}>{title}</Txt>
      {body ? <Txt color={colors.inkSoft} style={{ textAlign: 'center', marginTop: 2 }}>{body}</Txt> : null}
    </View>
  );
}

export function Loading({ label = 'Loading' }) {
  return (
    <View style={{ padding: space(10), alignItems: 'center', gap: space(3) }}>
      <ActivityIndicator color={colors.ink} />
      <Txt variant="caption" color={colors.inkSoft}>{label}</Txt>
    </View>
  );
}

export function ErrorNote({ message, onRetry }) {
  return (
    <Card style={{ borderColor: colors.dangerSoft }}>
      <Txt variant="bodyStrong" color={colors.dangerInk}>{message}</Txt>
      {onRetry ? <Button small variant="secondary" label="Try again" onPress={onRetry} style={{ alignSelf: 'flex-start', marginTop: space(3) }} /> : null}
    </Card>
  );
}

// ---- formatting helpers shared by all MFEs
export function formatTime(iso) {
  if (!iso) return '--:--';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
export function formatDay(iso) {
  return iso ? new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
}
export function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
export function formatMoney(amount, currency = 'INR') {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
}

const styles = StyleSheet.create({
  screenInner: { width: '100%', alignSelf: 'center', paddingHorizontal: space(4), paddingTop: space(2), gap: space(4) },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardEdge,
    ...shadow.card,
  },
  button: {
    minHeight: 48, paddingHorizontal: space(5), borderRadius: radius.pill,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space(2),
  },
  buttonSmall: { minHeight: 34, paddingHorizontal: space(3.5) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill, alignSelf: 'flex-start' },
  field: {
    height: 50, borderRadius: radius.md, backgroundColor: colors.cardSolid, borderWidth: 1, borderColor: colors.line,
    paddingHorizontal: space(4), fontFamily: font.medium, fontSize: 16, color: colors.ink,
  },
  fieldSmall: { height: 34, borderRadius: radius.pill, fontSize: 13, paddingHorizontal: space(3.5) },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(2) },
  empty: { alignItems: 'center', paddingVertical: space(6), paddingHorizontal: space(4) },
  emptyIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center', marginBottom: space(2) },
});
