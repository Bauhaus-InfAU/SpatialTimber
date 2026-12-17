// The language mechanism as a tool uses it (the example the tools copy, 2026-12-17): one text table, English and
// German side by side, read with useTexts; numbers through useNumbers; names through roomName and aptType.
import { texts, useTexts, useNumbers, missingGerman, plural, roomName, aptType, useLang, ValueRow, Section } from "../src/index";

export const T = texts({
  title: ["Language", "Sprache"],
  note: ["Switch EN DE in the header: every word here follows.", "EN DE oben in der Kopfzeile umschalten: jedes Wort hier folgt."],
  area: ["Floor area", "Wohnfläche"],
  share: ["Daylit share", "Belichteter Anteil"],
  rooms: [(n: number) => `${n} ${plural(n, "room", "rooms")}`, (n: number) => `${n} ${plural(n, "Raum", "Räume")}`],
  none: [(room: string) => `Nothing fits in the ${room}`, (room: string) => `Kein Möbelstück passt in den Raum „${room}“`],
  missing: ["A text without German yet", null],
});

export function LangDemo() {
  const t = useTexts(T), { num, pct, when } = useNumbers(), lang = useLang();
  return (
    <Section title={t.title} tag={lang.toUpperCase()} note={t.note}>
      <ValueRow label={t.area}>{`${num(72.45, 1)} m²`}</ValueRow>
      <ValueRow label={t.share}>{pct(0.375, 1)}</ValueRow>
      <ValueRow label={aptType("3r", lang, true)}>{t.rooms(3)}</ValueRow>
      <ValueRow label={roomName("Living room", lang)}>{num(12500)}</ValueRow>
      <ValueRow label={when(new Date(2027, 0, 11, 10, 0), "datetime")}>{t.none(roomName("Kitchen", lang))}</ValueRow>
      <ValueRow label={t.missing}>{missingGerman(T).join(", ")}</ValueRow>
    </Section>
  );
}
