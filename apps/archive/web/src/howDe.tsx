// How it works for the Apartment Archive in German: the same document as how.tsx, written in German (ui rule 31), on
// the same example interior and with the same drawings, their labels in German.
import { CannotDo, FactsTable, HowFigure, HowFigureRow, HowList, HowSub, HowText, IoFigure, Walkthrough } from "@spatialtimber/ui";
import type { HowItWorks } from "@spatialtimber/ui";
import { Example } from "./how";
import type { SetNames } from "./how";
import { ARCHIVE_LINKS, ARCHIVE_PAPER } from "./links";

type Show = Parameters<typeof Example>[0]["show"];
const ex1 = (show: Show, label: string) => <Example show={show} label={label} lang="de" />;

// 2 Eingaben und Ergebnisse, im Detail
const IO_MORE = (
  <>
    <HowSub>Ein Eintrag des Archivs, gezeichnet</HowSub>
    <HowText>Jeder Eintrag ist der Grundriss einer Wohnung. Unten ein echter: eine 3-Zimmer-Wohnung mit 82 m², entworfen am 2. Dezember 2026. Links der Umriss, den das Modell erhielt, rechts der Grundriss, den es zeichnete.</HowText>
    <IoFigure
      inputs={[{ title: "Die Vorgaben", caption: "Der Umriss der Wohnung im Raster von 0,625 m, jede Seite nach dem, was dahinter liegt, und die Lage des Wohnungseingangs.", drawing: ex1("outline", "Der Umriss des Beispiels"),
        facts: [{ label: "Umriss", value: "13,125 × 6,25 m" }, { label: "Typ", value: "3 Zimmer" }, { label: "Fassade", value: "Süd und Ost" }, { label: "Abzugrenzen von", value: "2 bestehenden Entwürfen" }] }]}
      engine={{ kind: "Learned model + rule engine", title: "KI-Entwerfer, dann die Prüfungen", detail: "Claude Opus, dann 24 Kriterien",
        facts: [{ label: "Lauf", value: "1,2 Minuten" }, { label: "Tokens", value: "155.698" }, { label: "Erfasste Kosten", value: "0,35 US$" }] }}
      outputs={[{ title: "Der Grundriss", caption: "Räume, Türen und Öffnungen im Raster; Fenster in jedem geraden Stück Außenwand von mindestens 1,25 m.", drawing: ex1("rooms", "Der Grundriss des Beispiels"),
        facts: [{ label: "Räume und Zonen", value: "6" }, { label: "Kriterien erfüllt", value: "24 von 24" }, { label: "Möblierbarkeit", value: "97,6" }] }]}
    />
    <HowSub>Was ein Eintrag festhält</HowSub>
    <FactsTable rows={[
      { label: "Der Grundriss", value: "Räume im Raster", note: "jedes Quadrat von 0,625 m einem Raum zugeordnet, mit Türen und Öffnungen; im Beispiel Wohnzimmer, offene Küche, Schlafzimmer, Kinderzimmer, Bad und Flur" },
      { label: "Der Umriss", value: "die Art jeder Seite", note: "Fassade, Nachbar, Treppenhauskern oder öffentlicher Flur" },
      { label: "Die Prüfung", value: "24 von 24 erfüllt", note: "Möblierbarkeit 97,6" },
      { label: "Die Kennwerte", value: "6, in diesem Werkzeug gezeigt", note: "Flächeneffizienz 85 %, Belichtung 89 %, 0,49 Fenster je 10 m², 3 Durchgangszimmer, Nassräume 0 von 1, 1 Schacht" },
      { label: "Wer ihn entwarf", value: "Claude Opus", note: "in Claude Code; Modell, Werkzeug, Denkaufwand (hier niedrig), der gesendete Prompt und die Vorgaben" },
      { label: "Der Lauf", value: "1,2 Minuten", note: "155.698 Tokens, 0,35 US$ erfasste Kosten" },
    ]} />
    <HowSub>Was Besucher eingeben und erhalten</HowSub>
    <FactsTable rows={[
      { label: "Bereiche", value: "im Diagramm oder auf einer Karte", note: "alle Grundrisse innerhalb aller Bereiche, die am besten möblierbaren zuerst, als Raster von Grundrissen" },
      { label: "Ein Klick auf einen Grundriss", value: "der Grundriss öffnet sich", note: "mit Möbeln, seiner Flächenverteilung und jedem Kennwert im Vergleich mit allen Grundrissen seines Typs" },
      { label: "Ein gewählter Kennwert", value: "der Grundriss danach eingefärbt", note: "zeigt, woher der Wert kommt" },
      { label: "Ein gezeichneter Umriss", value: "Umriss abgleichen", note: "Grundrisse mit gleichem Umriss sofort; andere gestreckt angepasst, platziert und laufend bewertet" },
    ]} />
  </>
);

// 3 So funktioniert es, Schritt für Schritt am Beispiel
const STEPS_MORE = (n: SetNames) => (
  <>
    <HowSub>Wie ein Grundriss entstand, Schritt für Schritt</HowSub>
    <Walkthrough stages={[
      { title: "Vorgaben", by: "Procedure", figure: ex1("outline", "Die Vorgaben des Beispiels"),
        text: "Ein Skript gibt dem KI-Modell einen Wohnungsumriss, den Typ (hier 3 Zimmer), die Entwurfsdateien des Projekts (24 Kriterien, 2 Ziele und 4 Strategien in Kraft) und eine Tabelle der kleinsten Raumgrößen in Rasterquadraten. Hat der Umriss bereits Grundrisse, ist die Aufgabe eine Alternative: Der neue Grundriss muss einer anderen Idee folgen. Das Beispiel hatte sich von 2 bestehenden Entwürfen abzugrenzen." },
      { title: "Ein KI-Modell entwirft", by: "Learned model", figure: ex1("rooms", "Der Grundriss wie abgegeben"),
        text: "Das Modell arbeitet allein in einem eigenen Ordner und darf nur die Werkzeuge ausführen, die es erhält. Der Prompt verbietet, eine Anforderung zu lockern oder zu erfinden. Im Beispiel: Claude Opus in Claude Code mit niedrigem Denkaufwand, 1,2 Minuten.",
        steps: ["Die Vorgaben und die Entwurfsdateien lesen.", "Zusammenrechnen, wie viel Außenwand die Räume brauchen, die ein Fenster benötigen.", "Den Grundriss als Raster von Buchstaben zeichnen, ein Buchstabe je Raum.", "Die Prüfung des Projekts darauf anwenden; höchstens 5 verschiedene Zeichnungen.", "Die erste, die besteht, abgeben, mit einem kurzen Konzept und der eigenen Einschätzung der Punkte, die kein Werkzeug prüft."] },
      { title: "Die Prüfung", by: "Rule engine",
        text: "Die Prüfung des Projekts misst den Grundriss an jedem angekreuzten Punkt der Kriterien (unten aufgeführt). Ein Grundriss, der einen Punkt verletzt, wird nicht übernommen. Sie vergleicht ihn außerdem mit den bestehenden Entwürfen desselben Umrisses, Spiegelungen eingeschlossen: Stimmen 85 % oder mehr der Quadrate überein, ist es derselbe Entwurf, keine Alternative.",
        measured: [{ label: "Kriterien erfüllt", value: "24 von 24" }, { label: "Übereinstimmung mit E1, E2", value: "höchstens 41 %", note: "unter der Grenze von 85 %" }] },
      { title: "Die Möblierungsprüfung", by: "Rule engine", figure: ex1("furniture", "Die Möbel des Furnisher im Beispiel"),
        text: "Die Furnisher-Engine stellt die Standardmöbel jedes Raumtyps an die Wände und hält Türen, Fenster und Bewegungsflächen frei. Die Bewertung der Wohnung ist der nach Fläche gewichtete Mittelwert der Räume; sie muss mindestens 90 betragen, mit jedem Möbelstück gestellt.",
        steps: ["Jedes geforderte Möbelstück erhält 0 (kein Platz), 0,75 (ein Platz) oder 1 (zwei oder mehr Plätze).", "Mal 0,85, wenn es nur in einer Ersatzvariante passt.", "Die Werte der Möbelstücke, gewichtet (im Schlafzimmer 0,6 und 0,4, im Kinderzimmer 0,7 und 0,3, sonst gleich), ergeben für den Raum 0 bis 100.", "Die Räume, nach Fläche gemittelt, ergeben die Bewertung der Wohnung."],
        measured: [{ label: "Wohnzimmer", value: "92,5" }, { label: "Andere Räume", value: "100" }, { label: "Wohnung", value: "97,6" }] },
      { title: "Ins Archiv", by: "Procedure",
        text: "Beim Import wird der Grundriss unter dem geltenden Regel- und Möbelsatz erneut geprüft und erst dann mit allem über seine Entstehung ins Archiv geschrieben. Nichts im Archiv wird überschrieben. Dann misst ihn der Code des Projekts (unten)." },
    ]} />
    <HowSub>{`Die 24 Entwurfskriterien des Kriteriensatzes „${n.std}“: von 1762 der 1804 Grundrisse erfüllt`}</HowSub>
    <HowText>Aus den Entwurfsdateien des Projekts; die Zahlen sind die des Projekts.</HowText>
    <FactsTable rows={[
      { label: "Räume", value: "die Räume des Typs, 1 Küche", note: "Mindestflächen: Wohnzimmer 14,7 m², Schlafzimmer 9,0, Kinderzimmer 7,2, Küche 5,3, Bad 3,4, WC 2,5, Flur 0,7; Breiten von 2,35 m für Wohn- und Schlafräume; das Schlafzimmer ist der größte Schlafraum" },
      { label: "Loggia", value: "an einer Fassade", note: "vom Wohnzimmer aus erreichbar" },
      { label: "Raumform", value: "höchstens 8 Ecken", note: "ein Stück; keine Löcher oder Engstellen; Wohn- und Schlafräume höchstens 2,5-mal so lang wie breit" },
      { label: "Licht", value: "1,25 m Außenwand", note: "für jedes Wohnzimmer, jeden Wohn- und Schlafraum, jedes Schlafzimmer, Kinderzimmer und jede abgetrennte Küche; kein Flur an der Fassade" },
      { label: "Küche", value: "offen über mindestens 2,5 m", note: "eine Küche, die nur vom Wohnzimmer aus erreichbar ist, ist zu ihm offen" },
      { label: "Erschließung", value: "vom Flur", note: "oder vom Wohnzimmer oder Wohn- und Schlafraum; ab 2 Zimmern öffnet sich der Wohnungseingang in einen Flur; kein Schlafzimmer nur durch Wohnzimmer oder Küche erreichbar" },
      { label: "Türen und Öffnungen", value: "1,25 m breit", note: "jede Tür und Öffnung; der Wohnungseingang an der vorgegebenen Wand; Schlafzimmer und Bäder geschlossen; 1,1 m neben einer frei stehenden Wand" },
      { label: "Möbel", value: "Bewertung ≥ 90", note: "der volle Standardsatz in jedem Raum außer dem Flur" },
    ]} />
    <HowText>{`Die 42 Grundrisse für ein Projekt mit dem Kriteriensatz „${n.bav}“ wurden zusätzlich nach den 29 Kriterien dieses Kriteriensatzes geprüft: 38 erfüllen ihn. Keiner der 1762 erfüllt ihn; jeder verfehlt das Kriterium zu den Räumen des Wohnungstyps.`}</HowText>
    <HowSub>Wie jeder Kennwert berechnet wird</HowSub>
    <HowText>Alle mit dem Code des Projekts, demselben Code, den das Design Studio verwendet, aus den Rasterquadraten des Grundrisses gelesen. Am Beispiel:</HowText>
    <HowFigureRow items={[
      { figure: ex1("eff", "Flächeneffizienz am Beispiel"), caption: "Flächeneffizienz: 1 minus der Anteil des Flurs an der Fläche. Der Flur (schraffiert) nimmt hier 15 % ein: 85 %." },
      { figure: ex1("day", "Belichtung am Beispiel"), caption: "Belichtung: der Anteil der Fläche der Aufenthaltsräume (Wohnen, Schlafen und Küche, innerhalb der Wände gemessen), der in gerader Linie im Raum höchstens 3,75 m von einem Fenster entfernt liegt; eine offene Küche zählt zum Wohnzimmer, zu dem sie offen ist. 6,7 m² des Wohnzimmers und seiner Küche liegen weiter entfernt: 89 %." },
      { figure: ex1("win", "Fenster am Beispiel"), caption: "Fenster je 10 m²: Ein Fenster ist jedes gerade Stück Außenwand eines Raums von mindestens 1,25 m. 4 Fenster auf 82 m²: 0,49." },
    ]} />
    <HowFigureRow items={[
      { figure: ex1("walk", "Durchgangszimmer am Beispiel"), caption: "Durchgangszimmer: durch einen Wohn- oder Schlafraum oder eine abgetrennte Küche erreichbar. Die Engine beurteilt Bereiche: Der Flur ist zum Wohnzimmer offen, also zählen 3." },
      { figure: ex1("wet", "Nassräume am Beispiel"), caption: "Nassräume an der Außenwand: der Anteil der Bäder und WCs mit Außenwand. Das Bad liegt innen: 0 von 1." },
      { figure: ex1("shafts", "Schächte am Beispiel"), caption: "Schächte: die wenigsten, die die Wohnung braucht, jeder an einer Wand, jede Leitung in Reichweite (WC 2,5 m, sonst 4 m, entlang der Wände). Hier 1." },
    ]} />
  </>
);

// 4 Woher es kommt, im Detail
const ORIGIN_MORE = (n: SetNames) => (
  <>
    <HowSub>Wer die 1804 Grundrisse entwarf</HowSub>
    <HowText>Gezählt aus der eigenen Aufzeichnung des Archivs zu jedem Entwurfslauf. Ein reparierter Grundriss oder einer mit verschobenen Türen zählt für das Modell, das den Ausgangsgrundriss entwarf.</HowText>
    <FactsTable rows={[
      { label: "Claude Opus", value: "1489", note: "Anthropic, in Claude Code; 42 davon im Design Studio" },
      { label: "gpt-6-astra", value: "229", note: "OpenAI, in Codex CLI" },
      { label: "Claude Fable 5.1", value: "78", note: "Anthropic, in Claude Code als Subagent" },
      { label: "Claude Opus 5.5", value: "3", note: "Anthropic, in Claude Code" },
      { label: "Claude Sonnet", value: "2", note: "Anthropic, in Claude Code" },
      { label: "Nicht erfasst", value: "3" },
    ]} />
    <HowSub>Wie sie hinzukamen</HowSub>
    <FactsTable rows={[
      { label: "Neu entworfen", value: "639", note: "der erste Grundriss für seinen Umriss im Lauf" },
      { label: "Als Alternative entworfen", value: "761", note: "eine andere Idee für einen Umriss, der schon Grundrisse hatte" },
      { label: "Per Skript repariert", value: "175", note: "ein früherer Grundriss, der eine Regel verletzte, ohne KI ausgebessert: Türform 95, Küchenzone verschoben 51, offene Küche 23, Raumbezeichnungen getauscht 23" },
      { label: "Türen verschoben", value: "175", note: "ein früherer Grundriss, dessen Türen ein Skript dorthin verschob, wo die Regeln sie jetzt verlangen" },
      { label: "Aufträge aus dem Design Studio", value: "9", note: "in einem Projekt des Design Studio entworfen und dort von einer Person bestätigt" },
      { label: "Sonstige", value: "3", note: "Analyseläufe" },
      { label: "Aus dem Design Studio übernommen", value: "42", note: `für ein Projekt mit dem Kriteriensatz „${n.bav}“ entworfen, am 18. und 19. Dezember 2026: 38 erfüllen diesen Kriteriensatz, 4 keinen Kriteriensatz; diese erscheinen nur unter „Alle Grundrisse“` },
    ]} />
    <HowText>Die Entwurfsläufe des Archivs liefen vom 23. November bis 8. Dezember 2026: 1403 Läufe, im Median 1,9 Minuten und etwa 202.000 Tokens je Lauf, insgesamt 58 Stunden und 774 US$ erfasste Kosten. Die reparierten Grundrisse und die mit verschobenen Türen stammen aus den früheren Entwurfsarchiven des Projekts vom Oktober 2026, meist von gpt-6-astra und Claude Fable 5.1 entworfen. 291 Grundrisse wurden für Umrisse aus Projekten des Design Studio entworfen (erschlossen aus dem Projekt, das ihre Vorgaben nennen).</HowText>
    <HowSub>Die Zahlen</HowSub>
    <FactsTable rows={[
      { label: "1 Zimmer (Wohn- und Schlafraum)", value: "235" }, { label: "2 Zimmer", value: "340" }, { label: "3 Zimmer", value: "475" }, { label: "4 Zimmer", value: "489" }, { label: "5 Zimmer", value: "265" },
      { label: "Umrisse", value: "604", note: "1 bis 29 Grundrisse teilen sich einen; 229 Umrisse haben einen einzigen Grundriss" },
      { label: "Wohnfläche", value: "27 bis 146 m²", note: "Median 84 m²" },
      { label: "Möblierbarkeit", value: "78 bis 100", note: `Median 97; 90 oder mehr bei jedem Grundriss, der den Kriteriensatz „${n.std}“ erfüllt` },
    ]} />
  </>
);

// 5 Das Ergebnis lesen, im Detail
const READ_MORE = (
  <>
    <HowSub>Das Diagramm und die Bereiche</HowSub>
    <HowText>Jede Linie ist ein Grundriss; jede senkrechte Achse ist ein Kennwert, und wo eine Linie eine Achse kreuzt, liegt der Wert dieses Grundrisses. Oben ist immer besser: Bei Durchgangszimmern und Schächten ist weniger besser, darum laufen diese Achsen nach unten.</HowText>
    <HowList items={[
      "Entlang einer Achse ziehen setzt einen Bereich: Linien außerhalb verblassen, und das Raster der Grundrisse behält nur die Grundrisse innerhalb aller Bereiche.",
      "Oder die Karte eines Kennwerts im rechten Panel öffnen und auf seiner Skala ziehen: derselbe Bereich, dort gesetzt, wo der Wert erklärt wird. Die grauen Säulen zeigen die Verteilung der Grundrisse dieses Typs; das Dreieck markiert diesen Grundriss.",
      "Ein Klick auf eine Linie oder einen Grundriss öffnet ihn: mit Möbeln, seiner Flächenverteilung (ein Quadrat = 1 m²) und seinen Kennwerten.",
      "Auf einen Kennwert zeigen färbt den Grundriss danach ein; ein Klick hält ihn fest. Die Grundrisse im Raster nehmen dieselben Farben an.",
      "Jeder Balken sagt, wie gut dieser Grundriss bei diesem Kennwert ist; länger ist besser. „Besser als 57 % von 3 Zi.“ heißt: 57 % der 3-Zimmer-Grundrisse schneiden schlechter ab.",
    ]} />
    <HowSub>Die Achsen</HowSub>
    <FactsTable rows={[
      { label: "Typ", value: "1 bis 5 Zimmer" }, { label: "Fläche", value: "m²" },
      { label: "Räume", value: "Anzahl", note: "alle Räume und Zonen, Flur und Bad eingeschlossen" },
      { label: "Möblierbarkeit", value: "Bewertung", note: "die Bewertung des Furnisher; das Diagramm zeigt 90 bis 100" },
      { label: "Flächeneffizienz", value: "%", note: "die Fläche, die Räume ist, nicht Flur" },
      { label: "Fenster", value: "je 10 m²" },
      { label: "Belichtung", value: "% belichtet", note: "die Fläche der Aufenthaltsräume, Küchen eingeschlossen, höchstens 3,75 m von einem Fenster" },
      { label: "Durchgangszimmer", value: "Räume", note: "weniger ist besser" },
      { label: "Küche", value: "offen oder eigener Raum", note: "eine Wahl, keine Leistung" },
      { label: "Nassräume außen", value: "Anteil", note: "Bäder und WCs mit Außenwand" },
      { label: "Schächte", value: "Anzahl", note: "weniger ist besser" },
    ]} />
  </>
);

// 6 Grenzen, im Detail
const LIMITS_MORE = (
  <CannotDo items={[
    { title: "Keine Prüfung durch Architekten", text: "Die Entwürfe wurden allein durch die Prüfungen angenommen. Nur die 9 Entwürfe aus Aufträgen des Design Studio hat eine Person bestätigt." },
    { title: "Durchgangszimmer zählen Bereiche", text: "Ein Flur, der zum Wohnzimmer offen ist, lässt jeden Raum daran mitzählen, wie im Beispiel." },
    { title: "Fenster sind nicht entworfen", text: "Jedes gerade Stück Außenwand von mindestens 1,25 m zählt als Fenster." },
    { title: "Wände folgen dem Raster", text: "Wanddicken ergeben sich aus dem Raster (ein Element von 0,15 m), nicht aus dem Entwurf; Flächen sind lichte Raumflächen." },
    { title: "Belichtung ist ein Abstand", text: "Der Abstand zum Fenster in gerader Linie, keine Lichtsimulation: Ausrichtung und Verschattung zählen nicht." },
    { title: "Ein ungleicher Bestand", text: "Manche Umrisse haben bis zu 29 Grundrisse, 229 haben einen; Typen und Größen folgen den Gebäuden des Projekts." },
  ]} />
);

export const archiveHowDe = (n: SetNames): HowItWorks => ({
  headline: "1804 Wohnungsgrundrisse: von KI entworfen, nach Kriterien geprüft",
  kind: "Collection",
  does: `Ein Bestand von 1804 Wohnungsgrundrissen, jeder von einem KI-Modell in einem vorgegebenen Umriss entworfen, nach den Kriteriensätzen des Archivs geprüft und mit dem Code des Projekts gemessen. 1762 erfüllen alle 24 Kriterien des Kriteriensatzes „${n.std}“, die Möblierungsprüfung eingeschlossen: Mit diesen öffnet die Seite. 42, im Design Studio für ein Projekt mit dem Kriteriensatz „${n.bavLong}“ entworfen, sind zusätzlich nach diesem Kriteriensatz geprüft. Grenzen Sie im Diagramm die gewünschten Grundrisse ein, oder zeichnen Sie einen Umriss und sehen Sie, welche hineinpassen.`,
  io: {
    inputs: [{ title: "Bereiche", detail: "für jeden Kennwert im Diagramm" }, { title: "Erfüllte Kriterien", detail: "ein Kriteriensatz oder alle Grundrisse" }, { title: "Ein Umriss", detail: "im Raster von 0,625 m gezeichnet" }],
    engine: { kind: "Collection", title: "Grundrissarchiv", detail: "1804 geprüfte Grundrisse" },
    outputs: [{ title: "Grundrisse", detail: "nach Möblierbarkeit sortiert" }, { title: "Kennwerte", detail: "im Grundriss gezeichnet" }],
  },
  steps: [
    { title: "Vorgaben", text: "Ein Skript gibt einem KI-Modell einen Wohnungsumriss, seinen Typ und die Entwurfsdateien des Projekts." },
    { title: "Entwurf", text: "Das Modell zeichnet den Grundriss im Raster von 0,625 m und prüft ihn, höchstens 5 Zeichnungen, und gibt die erste ab, die besteht." },
    { title: "Prüfung", text: `Die eigenen Läufe des Archivs übernehmen einen Grundriss nur, wenn er alle 24 Kriterien des Kriteriensatzes „${n.std}“ erfüllt, eine Möblierbarkeit von 90 oder mehr eingeschlossen. Grundrisse aus dem Design Studio werden nach jedem Kriteriensatz des Archivs geprüft.` },
    { title: "Messung", text: "Der Code des Projekts misst Flächeneffizienz, Belichtung, Fenster, Durchgangszimmer, Nassräume und Schächte." },
  ],
  origin: {
    kind: "collection",
    facts: [{ value: "1804", label: "Grundrisse" }, { value: "604", label: "Wohnungsumrisse" }, { value: "1762", label: `erfüllen alle 24 Kriterien: ${n.std}` }, { value: "≥ 90", label: `Möblierbarkeit jedes Grundrisses, der den Kriteriensatz „${n.std}“ erfüllt` }],
    text: `Von KI-Modellen entworfen, jeder in einem eigenen Lauf: Claude Opus 1489, gpt-6-astra 229, Claude Fable 5.1 78, andere 8. Die eigenen Läufe des Archivs übernahmen einen Grundriss erst, nachdem er jedes Kriterium des Kriteriensatzes „${n.std}“ bestanden hatte; die 42 aus dem Design Studio tragen die Kriteriensätze, die sie erfüllen. Wer jeden entwarf und nach welchen Vorgaben, wird mit ihm aufbewahrt.`,
  },
  reading: {
    figure: (
      <HowFigure label="Der Beispielgrundriss nach Belichtung eingefärbt: die Räume an den Fenstern belichtet, der hintere Teil des Wohnzimmers und seine innen liegende Küche unbelichtet" legend={{ lo: "unbelichtet", hi: "belichtet" }}>
        <Example show="day" px={380} at={{ x: 10, y: 2, h: 196 }} label="Das Beispiel nach Belichtung eingefärbt" lang="de" />
      </HowFigure>
    ),
    points: [
      "Jede Linie im Diagramm ist ein Grundriss; Ziehen entlang einer Achse hält einen Bereich fest.",
      "Einen Kennwert im Panel wählen: Der Grundriss zeigt, woher sein Wert kommt.",
      "Die Balken vergleichen mit jedem Grundriss desselben Typs: länger ist besser.",
      `Das Menü des Diagramms wählt den Kriteriensatz, den die Grundrisse erfüllen müssen, oder alle Grundrisse; es öffnet mit dem Kriteriensatz „${n.std}“.`,
    ],
  },
  limits: [
    "Jeder Entwurf wurde durch die Prüfungen beurteilt; kein Architekt hat jeden einzelnen geprüft.",
    "Die Grundrisse sind im Raster von 0,625 m gezeichnet; Wände und Fenster folgen dem Raster.",
    `Kennwerte und Kriterien sind die des Projekts, keine Prüfung nach Bauordnung. Der Kriteriensatz „${n.bav}“ ist die Auslegung der Bestimmungen durch das Projekt, keine amtliche Prüfung.`,
    "Die meisten Umrisse haben einen Grundriss, ein frei gezeichneter Umriss hat daher oft keinen.",
  ],
  sources: [...ARCHIVE_LINKS, ARCHIVE_PAPER],
  more: { 2: IO_MORE, 3: STEPS_MORE(n), 4: ORIGIN_MORE(n), 5: READ_MORE, 6: LIMITS_MORE },
});
