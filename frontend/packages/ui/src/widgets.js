import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Txt } from './components';
import { colors, radius, shadow, space } from './tokens';

const CITY = { COK: 'Kochi', DXB: 'Dubai', TRV: 'Thiruvananthapuram', BLR: 'Bengaluru' };
export const cityOf = (code) => CITY[code] ?? code;

/** COK - - - ✈ - - - DXB, with departure time underneath. */
export function RouteLine({ origin, destination, time, timeLabel = 'Departs', strikeTime }) {
  return (
    <View style={styles.route}>
      <View style={{ flexShrink: 1 }}>
        <Txt variant="display">{origin}</Txt>
        <Txt variant="caption" color={colors.inkSoft} numberOfLines={1}>{cityOf(origin)}</Txt>
      </View>
      <View style={styles.routeMid}>
        <View style={styles.dash} />
        <View style={styles.plane}><Ionicons name="airplane" size={16} color={colors.accent} /></View>
        <View style={styles.dash} />
      </View>
      <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
        <Txt variant="display">{destination}</Txt>
        <Txt variant="caption" color={colors.inkSoft} numberOfLines={1}>{cityOf(destination)}</Txt>
      </View>
      {time ? (
        <View style={styles.routeTime}>
          <Txt variant="caption" color={colors.inkSoft}>{timeLabel} </Txt>
          {strikeTime ? <Txt variant="caption" color={colors.inkFaint} tabular style={{ textDecorationLine: 'line-through', marginRight: 6 }}>{strikeTime}</Txt> : null}
          <Txt variant="caption" color={strikeTime ? colors.accentInk : colors.ink} tabular>{time}</Txt>
        </View>
      ) : null}
    </View>
  );
}

export function SeatLegend() {
  const item = (label, swatch) => (
    <View style={styles.legendItem} key={label}>
      <View style={[styles.swatch, swatch]} />
      <Txt variant="micro" color={colors.inkSoft}>{label}</Txt>
    </View>
  );
  return (
    <View style={styles.legend}>
      {item('Open', { backgroundColor: colors.seatOpen, borderWidth: 1, borderColor: colors.seatEdge })}
      {item('Taken', { backgroundColor: colors.seatTaken })}
      {item('On hold', { backgroundColor: colors.seatHeld, borderWidth: 1, borderColor: colors.seatTaken, borderStyle: 'dashed' })}
      {item('Your seat', { backgroundColor: colors.seatOpen, borderWidth: 2, borderColor: colors.accent })}
      {item('Selected', { backgroundColor: colors.ink })}
    </View>
  );
}

// ---- Toasts: live alerts slide in at the top, any MFE (or the shell) can raise one.
const listeners = new Set();
let seq = 0;
export function toast({ title, body, tone = 'ink', icon = 'notifications-outline' }) {
  const t = { id: (seq += 1), title, body, tone, icon };
  listeners.forEach((l) => l(t));
}

const TONE = { ink: [colors.ink, colors.onInk], accent: [colors.accent, colors.onInk], success: [colors.success, colors.onInk], danger: [colors.danger, colors.onInk], sky: [colors.sky, colors.skyInk] };

function ToastItem({ item, onDone }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const native = Platform.OS !== 'web';
    Animated.spring(anim, { toValue: 1, useNativeDriver: native, friction: 8 }).start();
    const t = setTimeout(() => Animated.timing(anim, { toValue: 0, duration: 220, useNativeDriver: native }).start(onDone), 5000);
    return () => clearTimeout(t);
  }, [anim, onDone]);
  const [bg, fg] = TONE[item.tone] ?? TONE.ink;
  return (
    <Animated.View style={{ opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }] }}>
      <Pressable onPress={onDone} style={styles.toast} accessibilityRole="alert">
        <View style={[styles.toastIcon, { backgroundColor: bg }]}><Ionicons name={item.icon} size={16} color={fg} /></View>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">{item.title}</Txt>
          {item.body ? <Txt variant="caption" color={colors.inkSoft}>{item.body}</Txt> : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function ToastHost({ top = 12 }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const l = (t) => setItems((xs) => [t, ...xs].slice(0, 3));
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  return (
    <View pointerEvents="box-none" style={[styles.toastHost, { top }]}>
      {items.map((t) => <ToastItem key={t.id} item={t} onDone={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  route: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: space(2) },
  routeMid: { flex: 1, flexDirection: 'row', alignItems: 'center', marginTop: 16, minWidth: 60 },
  dash: { flex: 1, height: 0, borderTopWidth: 1.5, borderColor: colors.lineStrong, borderStyle: 'dashed' },
  plane: { paddingHorizontal: 6 },
  routeTime: { width: '100%', flexDirection: 'row', alignItems: 'center', marginTop: space(1) },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space(3), rowGap: space(2) },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  toastHost: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: space(2), zIndex: 50, paddingHorizontal: space(3) },
  toast: {
    width: '100%', maxWidth: 440, flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3),
    backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.cardEdge, ...shadow.float,
  },
  toastIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
