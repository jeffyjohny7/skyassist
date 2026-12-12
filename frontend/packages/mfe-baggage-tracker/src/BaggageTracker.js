import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { gql, useLiveEvent, useQuery } from '@skyassist/core';
import { Card, Chip, EmptyState, ErrorNote, Loading, Screen, SectionHeader, Txt, colors, formatTime, space } from '@skyassist/ui';

// Bags and alerts both live in MongoDB (event-shaped data); the BFF exposes them to this screen.
const BAGS = `query Bags {
  myBags { tag flightNo weightKg currentStage steps { stage label status airport location scannedAt } }
  notifications(limit: 10) { id kind title body createdAt read }
}`;
const MARK_READ = `mutation Read($ids: [ID!]!) { markNotificationsRead(ids: $ids) }`;

const KIND_ICON = { DELAY: 'time-outline', GATE: 'navigate-outline', REBOOKING: 'swap-horizontal-outline', VOUCHER: 'ticket-outline', BAG: 'briefcase-outline', INFO: 'information-circle-outline' };

export default function BaggageTracker() {
  const { data, error, loading, refetch } = useQuery(BAGS);
  const [fresh, setFresh] = useState(null); // tag that just moved

  useLiveEvent('bag.scanned', (scan) => { setFresh(scan.tag); refetch({ silent: true }); });
  useLiveEvent('notification', () => refetch({ silent: true }));
  useLiveEvent('resync', () => refetch({ silent: true }));

  // Opening the screen marks what you can see as read (after a moment, so the "new" dots are noticed).
  const unread = data?.notifications.filter((n) => !n.read).map((n) => n.id) ?? [];
  const unreadKey = unread.join(',');
  useEffect(() => {
    if (!unreadKey) return undefined;
    const t = setTimeout(() => gql(MARK_READ, { ids: unreadKey.split(',') }).catch(() => {}), 2500);
    return () => clearTimeout(t);
  }, [unreadKey]);
  useEffect(() => {
    if (!fresh) return undefined;
    const t = setTimeout(() => setFresh(null), 4000);
    return () => clearTimeout(t);
  }, [fresh]);

  if (loading && !data) return <Loading label="Finding your bags" />;
  if (error && !data) return <Screen><ErrorNote message={error.message} onRetry={refetch} /></Screen>;

  return (
    <Screen>
      <View>
        <Txt variant="title">Your bags</Txt>
        <Txt color={colors.inkSoft}>Every scan shows up here the moment it happens.</Txt>
      </View>

      {data.myBags.length === 0 ? (
        <Card><EmptyState icon="briefcase-outline" title="No checked bags" body="Bags you check in appear here with every scan." /></Card>
      ) : data.myBags.map((bag) => (
        <Card key={bag.tag} style={fresh === bag.tag && { borderColor: colors.accent }}>
          <View style={styles.bagHead}>
            <View style={styles.bagIcon}><Ionicons name="briefcase-outline" size={18} color={colors.ink} /></View>
            <View style={{ flex: 1 }}>
              <Txt variant="heading">{bag.tag}</Txt>
              <Txt variant="caption" color={colors.inkSoft}>{bag.flightNo}{bag.weightKg ? ` · ${bag.weightKg} kg` : ''}</Txt>
            </View>
            {fresh === bag.tag ? <Chip tone="accent" icon="flash-outline" label="Just scanned" /> : null}
          </View>
          <View style={{ marginTop: space(4) }}>
            {bag.steps.map((s, i) => <Step key={s.stage} step={s} last={i === bag.steps.length - 1} />)}
          </View>
        </Card>
      ))}

      <SectionHeader title="Updates" />
      <Card padded={false}>
        {data.notifications.length === 0 ? <EmptyState icon="notifications-outline" title="You're all caught up" body="Delay, gate and bag alerts arrive here." /> : (
          data.notifications.map((n, i) => (
            <View key={n.id} style={[styles.note, i > 0 && styles.noteLine]}>
              <View style={styles.noteIcon}><Ionicons name={KIND_ICON[n.kind] ?? KIND_ICON.INFO} size={16} color={colors.ink} /></View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{n.title}</Txt>
                <Txt variant="caption" color={colors.inkSoft}>{n.body}</Txt>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Txt variant="micro" color={colors.inkFaint} tabular>{formatTime(n.createdAt)}</Txt>
                {!n.read ? <View style={styles.unreadDot} /> : null}
              </View>
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}

/** One stage on the timeline: done = ink, current = orange ring, pending = hollow. */
function Step({ step, last }) {
  const done = step.status === 'done';
  const current = step.status === 'current';
  return (
    <View style={styles.step}>
      <View style={styles.rail}>
        <View style={[styles.dot, done && styles.dotDone, current && styles.dotCurrent]}>
          {done ? <Ionicons name="checkmark" size={11} color={colors.onInk} /> : null}
        </View>
        {!last ? <View style={[styles.railLine, done && { backgroundColor: colors.ink }]} /> : null}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : space(4) }}>
        <Txt variant="bodyStrong" color={step.status === 'pending' ? colors.inkFaint : colors.ink}>{step.label}</Txt>
        <Txt variant="caption" color={colors.inkSoft}>
          {step.scannedAt ? `${formatTime(step.scannedAt)} · ${[step.location, step.airport].filter(Boolean).join(', ')}` : 'Waiting for scan'}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bagHead: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  bagIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: space(3) },
  rail: { width: 20, alignItems: 'center' },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.lineStrong, backgroundColor: colors.cardSolid, alignItems: 'center', justifyContent: 'center' },
  dotDone: { backgroundColor: colors.ink, borderColor: colors.ink },
  dotCurrent: { borderColor: colors.accent, borderWidth: 5 },
  railLine: { flex: 1, width: 2, backgroundColor: colors.line, marginVertical: 2 },
  note: { flexDirection: 'row', gap: space(3), padding: space(4), alignItems: 'flex-start' },
  noteLine: { borderTopWidth: 1, borderTopColor: colors.line },
  noteIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
});
