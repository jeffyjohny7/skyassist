import { memo } from 'react';
import { Platform } from 'react-native';
import Svg, { Defs, G, Line, Path, Pattern, Rect, Text as SvgText } from 'react-native-svg';
import { colors, font } from './tokens';

/**
 * Top-down cabin seat map, nose to the left (fits a phone held normally, scales up on desktop).
 * Seat states:
 *   AVAILABLE  white seat, faint letter          tap to select
 *   BOOKED     solid grey                         not selectable
 *   HELD       hatched grey (someone is deciding) not selectable
 *   selected   ink, white letter                  the seat you picked / are holding
 *   mine       orange outline                     your current seat (when viewing your own flight)
 * Seats are SVG shapes, so it stays crisp at any size and runs the same on web, iOS and Android.
 */
const LETTERS_TOP_TO_BOTTOM = ['F', 'E', 'D', 'C', 'B', 'A']; // nose left: the aircraft's left side (A) is at the bottom
const ROW_PITCH = 30;
const SEAT_PITCH = 25;
const SEAT_W = 23;
const SEAT_H = 20;
const AISLE = 20;
const NOSE = 84;
const TAIL = 30;
const WING = 34;
const TOP = WING + 14;

function SeatMapImpl({ seats, selected, mine, onSelect }) {
  const rows = Math.max(...seats.map((s) => s.row), 1);
  const width = NOSE + 18 + rows * ROW_PITCH + TAIL;
  const seatY = (i) => TOP + 12 + i * SEAT_PITCH + (i >= 3 ? AISLE : 0);
  const bodyTop = TOP;
  const bodyBottom = seatY(5) + SEAT_H + 12;
  const height = bodyBottom + WING;
  const mid = (bodyTop + bodyBottom) / 2;
  const rowX = (row) => NOSE + 18 + (row - 1) * ROW_PITCH;
  const byId = new Map(seats.map((s) => [s.seatNo, s]));
  const firstEconomy = seats.filter((s) => s.cabin === 'ECONOMY').reduce((m, s) => Math.min(m, s.row), Infinity);

  const bodyL = NOSE - 4;
  const right = width - 6;
  const body = `M ${bodyL} ${bodyTop} L ${right - 14} ${bodyTop} Q ${right} ${bodyTop} ${right} ${bodyTop + 16}
    L ${right} ${bodyBottom - 16} Q ${right} ${bodyBottom} ${right - 14} ${bodyBottom} L ${bodyL} ${bodyBottom}
    C ${bodyL - 46} ${bodyBottom} 4 ${mid + 34} 4 ${mid} C 4 ${mid - 34} ${bodyL - 46} ${bodyTop} ${bodyL} ${bodyTop} Z`;
  const wingStart = rowX(Math.max(2, Math.round(rows * 0.35)));
  const wingEnd = wingStart + ROW_PITCH * 3.2;
  const wing = (edge, dir) => `M ${wingStart} ${edge} L ${wingStart + 26} ${edge + dir * (WING - 6)} L ${wingEnd + 14} ${edge + dir * (WING - 6)} L ${wingEnd} ${edge} Z`;

  return (
    <Svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', aspectRatio: width / height }} accessibilityLabel="Seat map">
      <Defs>
        <Pattern id="held" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
          <Rect width="5" height="5" fill={colors.seatHeld} />
          <Line x1="0" y1="0" x2="0" y2="5" stroke={colors.seatTaken} strokeWidth="2" />
        </Pattern>
      </Defs>

      <Path d={wing(bodyTop, -1)} fill="#E7ECF6" />
      <Path d={wing(bodyBottom, 1)} fill="#E7ECF6" />
      <Path d={body} fill={colors.cabin} stroke={colors.cabinEdge} strokeWidth="1.5" />
      {/* cockpit windows */}
      <Path d={`M 26 ${mid - 16} Q 18 ${mid} 26 ${mid + 16}`} stroke={colors.cabinEdge} strokeWidth="5" strokeLinecap="round" fill="none" />

      {/* column letters */}
      {LETTERS_TOP_TO_BOTTOM.map((l, i) => (
        <SvgText key={l} x={NOSE + 4} y={seatY(i) + 14} fontSize="9" fontFamily={font.medium} fill={colors.inkFaint} textAnchor="middle">{l}</SvgText>
      ))}

      {/* business / economy divider */}
      {Number.isFinite(firstEconomy) && firstEconomy > 1 ? (
        <Line x1={rowX(firstEconomy) - 4} y1={bodyTop + 6} x2={rowX(firstEconomy) - 4} y2={bodyBottom - 6} stroke={colors.cabinEdge} strokeDasharray="3 3" />
      ) : null}

      {Array.from({ length: rows }, (_, r) => r + 1).map((row) => (
        <G key={row}>
          {/* row number sits in the aisle */}
          <SvgText x={rowX(row) + SEAT_W / 2} y={seatY(2) + SEAT_H + AISLE / 2 + 4} fontSize="9" fontFamily={font.medium} fill={colors.inkFaint} textAnchor="middle">{row}</SvgText>
          {LETTERS_TOP_TO_BOTTOM.map((letter, i) => {
            const id = `${row}${letter}`;
            const seat = byId.get(id);
            if (!seat) return null;
            const isSelected = selected === id;
            const isMine = mine === id;
            const open = seat.status === 'AVAILABLE';
            let fill = colors.seatOpen;
            let stroke = colors.seatEdge;
            let strokeWidth = 1;
            let label = colors.inkFaint;
            if (seat.status === 'BOOKED') { fill = colors.seatTaken; stroke = colors.seatTaken; label = null; }
            if (seat.status === 'HELD') { fill = 'url(#held)'; stroke = colors.seatTaken; label = null; }
            if (isMine) { stroke = colors.accent; strokeWidth = 2; label = colors.accentInk; fill = colors.seatOpen; }
            if (isSelected) { fill = colors.ink; stroke = colors.ink; label = colors.onInk; }
            const x = rowX(row);
            const y = seatY(i);
            const tappable = (open || isSelected) && onSelect;
            return (
              <G
                key={id}
                onPress={tappable ? () => onSelect(id) : undefined}
                // On web a 'button' role becomes a <button> tag, which can't live inside SVG: label only there.
                accessibilityRole={tappable && Platform.OS !== 'web' ? 'button' : undefined}
                accessibilityLabel={`Seat ${id}, ${isSelected ? 'selected' : isMine ? 'your seat' : seat.status.toLowerCase()}`}
              >
                <Rect x={x} y={y} width={SEAT_W} height={SEAT_H} rx="5" fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
                <Rect x={x + 3} y={y + (i < 3 ? 2 : SEAT_H - 5)} width={SEAT_W - 6} height="3" rx="1.5" fill={isSelected ? '#3A3D45' : 'transparent'} />
                {label ? (
                  <SvgText x={x + SEAT_W / 2} y={y + 13.5} fontSize="8.5" fontFamily={font.semibold} fill={label} textAnchor="middle">{letter}</SvgText>
                ) : null}
              </G>
            );
          })}
        </G>
      ))}
    </Svg>
  );
}

export const SeatMap = memo(SeatMapImpl);

/** Window / middle / aisle, from the seat letter. */
export function seatPosition(seatNo) {
  const l = seatNo.slice(-1);
  if (l === 'A' || l === 'F') return 'Window';
  if (l === 'C' || l === 'D') return 'Aisle';
  return 'Middle';
}
