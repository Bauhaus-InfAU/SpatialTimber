// The plan editor's page parts, English and German: the chips beside a selected wall, door, room or piece of
// furniture, the label at the pointer, the edit card, the walls level between the apartments with its card, the room
// and apartment tags, the origin chip, the notes of the studio's one undo, the line while apartment outlines are
// moved, and the try-out page of the editor. See common.ts for how the texts of the page are laid out.
//
// The editor's logic (src/studio/editor) words its own sentences (a refusal's reason, a step, a room as "the bedroom
// 2") in its own table. Such a part comes in here as a value and stays as that part wrote it. So the German sentences
// below set a value where any wording fits: after a colon, or as the subject. The keys are named as German keyboards
// print them (Strg, Umschalt, Entf, Eingabe).
import { num, plural, texts } from "@spatialtimber/ui/src/lang";
import { aptType } from "@spatialtimber/ui/src/plan";

/** a number of metres with at most three digits, as the editor writes a moved distance */
const m3 = (v: number, comma: boolean) => { const s = String(+v.toFixed(3)); return comma ? s.replace(".", ",") : s; };

export const EDITOR = texts({
  // ── the keys and the two arrows every card of the editor carries ──
  undo: ["Undo", "Rückgängig"],
  undoKey: ["Undo (Ctrl+Z)", "Rückgängig (Strg+Z)"],
  redo: ["Redo", "Wiederholen"],
  redoKey: ["Redo (Ctrl+Shift+Z or Ctrl+Y)", "Wiederholen (Strg+Umschalt+Z oder Strg+Y)"],
  discard: ["discard", "verwerfen"],
  saving: ["Saving …", "Wird gespeichert …"],
  aStep: ["a step", "ein Schritt"],
  and: [(parts: readonly string[]) => parts.join(" and "), (parts: readonly string[]) => parts.join(" und ")],

  // ── the edit card (inside an apartment) ──
  editing: [(apartment: string) => `Editing ${apartment}`, (apartment: string) => `${apartment} wird bearbeitet`],
  showNotes: ["Show the notes", "Hinweise zeigen"],
  foldLine: ["Fold to one line", "Auf eine Zeile einklappen"],
  hideProblems: ["Hide the problems", "Probleme ausblenden"],
  showProblems: ["Show the problems to fix", "Zu behebende Probleme zeigen"],
  discardEdit: ["Throw this edit away and start again from the design", "Diese Bearbeitung verwerfen und wieder vom Entwurf ausgehen"],
  saveVariantTitle: ["Save the edit as one more design of this apartment (Ctrl+S)", "Bearbeitung als weiteren Entwurf dieser Wohnung speichern (Strg+S)"],
  saveVariant: ["Save as variant", "Als Variante speichern"],
  problemsToFix: ["The problems to fix", "Die zu behebenden Probleme"],
  selectRoom: ["Select this room on the canvas", "Diesen Raum auf der Zeichenfläche wählen"],
  allProblemsTitle: ["Clear the selection and list every problem", "Auswahl aufheben und alle Probleme auflisten"],
  allProblems: [(n: number) => `all ${n} problems`, (n: number) => `alle ${n} Probleme`],

  // ── a room's chip and tag ──
  roomType: ["Room type", "Raumtyp"],
  retypeRoom: ["Change the type of this room", "Raumtyp dieses Raums ändern"],
  retypeRoomEnter: ["Change the type of this room: the apartment opens with the change", "Raumtyp dieses Raums ändern: Die Wohnung wird mit der Änderung geöffnet"],
  removeRoom: ["Remove this room: its floor joins its neighbour (Delete)", "Diesen Raum entfernen: Seine Fläche geht an den Nachbarraum (Entf)"],
  noLongerFitsTag: ["This design no longer fits its outline", "Dieser Entwurf passt nicht mehr zu seinem Umriss"],
  newRoomIs: [(keeps: string) => `The new room is a … (a click elsewhere keeps ${keeps})`, (keeps: string) => `Der neue Raum ist … (ein Klick daneben behält ${keeps})`],
  openSheet: [
    (sheet: string, variant: string, task: string, job: string) => `Open the ${sheet} of ${variant} (${task} ${job})`,
    (_sheet: string, variant: string, _task: string, job: string) => `Auftragsblatt von ${variant} öffnen (Auftrag ${job})`,      // the settings' names are English: German has its fixed words, as texts/jobs.ts
  ],

  // ── the origin chip ──
  criteria: [(words: string) => `Criteria: ${words}`, (words: string) => `Kriterien: ${words}`],
  previousVariant: ["Previous variant", "Vorherige Variante"],
  nextVariant: ["Next variant", "Nächste Variante"],

  // ── entering an apartment ──
  noLongerFits: ["This design no longer fits the apartment's outline: adapt it through a job.", "Dieser Entwurf passt nicht mehr zum Wohnungsumriss: über einen Auftrag anpassen."],
  opening: ["Opening …", "Wird geöffnet …"],
  leave: ["leave", "verlassen"],
  opensOnceRead: ["opens once the designs are read …", "wird geöffnet, sobald die Entwürfe gelesen sind …"],
  cancel: ["cancel", "abbrechen"],
  layerName: ["Plan editor", "Grundrisseditor"],
  layerTitle: [
    "In Select: drag the walls between apartments; double-click an apartment to edit its plan",
    "Im Werkzeug Auswählen: Wände zwischen Wohnungen ziehen; Doppelklick auf eine Wohnung, um ihren Grundriss zu bearbeiten",
  ],

  // ── a door's chips ──
  theEntrance: ["the entrance", "der Eingang"],
  intoApartment: ["into the apartment", "in die Wohnung"],
  outOfApartment: ["out of the apartment", "aus der Wohnung heraus"],
  intoRoom: [(room: string) => `into ${room}`, (room: string) => `Richtung: ${room}`],
  setByHand: ["set by hand", "von Hand gesetzt"],
  automatic: ["automatic", "automatisch"],
  hinge: [(who: string, how: string) => `Hinge ${who} at its other end (F; now ${how})`, (who: string, how: string) => `Bandseite ans andere Ende: ${who} (F; jetzt ${how})`],
  opens: [
    (who: string, where: string, how: string) => `Open ${who} ${where} (Shift+F; now ${how})`,
    (who: string, where: string, how: string) => `Aufschlag wechseln: ${who}, ${where} (Umschalt+F; jetzt ${how})`,
  ],
  backToAutomatic: [
    (entrance: boolean, room: string) => `${entrance ? "The entrance" : "The door"} back to its automatic direction: into ${entrance ? "the apartment" : room}, toward the larger part of the room`,
    (entrance: boolean, room: string) => `${entrance ? "Eingang" : "Tür"} zurück zur automatischen Aufschlagrichtung (${entrance ? "in die Wohnung" : room}), zum größeren Teil des Raums hin`,
  ],
  selectedDoor: ["The selected door", "Die gewählte Tür"],
  entranceLabel: ["The entrance", "Der Eingang"],
  removeDoor: ["Remove the door (Delete)", "Tür entfernen (Entf)"],

  // ── a wall's chips ──
  selectedFreeWall: ["The selected free-standing wall", "Die gewählte frei stehende Wand"],
  selectedWall: ["The selected wall", "Die gewählte Wand"],
  selectedStretch: ["The selected stretch of a wall", "Das gewählte Wandstück"],
  doorHere: ["A door here (D)", "Hier eine Tür (D)"],
  doorOfHere: [(length: string) => `A door of ${length} here (D)`, (length: string) => `Hier eine Tür von ${length} (D)`],
  openWall: [
    (a: string, b: string) => `Open the wall: no wall between ${a} and ${b}, still two rooms (O)`,
    (a: string, b: string) => `Wand öffnen: ${a} und ${b} bleiben zwei Räume, ohne Wand dazwischen (O)`,
  ],
  openPiece: [
    (a: string, b: string, length: string) => `Open this piece: no wall between ${a} and ${b} over ${length}, still two rooms (O)`,
    (a: string, b: string, length: string) => `Dieses Stück öffnen: ${a} und ${b} bleiben zwei Räume, auf ${length} ohne Wand dazwischen (O)`,
  ],
  wallAgain: ["Make it a wall again (W)", "Wieder zur Wand machen (W)"],
  pieceWallAgain: ["Make this piece a wall again (W)", "Dieses Stück wieder zur Wand machen (W)"],
  pieceAllWall: ["Make this piece all wall: its door goes (W)", "Dieses Stück ganz zur Wand machen: Die Tür entfällt (W)"],
  splitWall: ["Split the wall here: each part then moves alone", "Wand hier teilen: Jeder Teil lässt sich dann einzeln verschieben"],
  removeFreeWall: ["Remove the free-standing wall (Delete)", "Frei stehende Wand entfernen (Entf)"],
  removeWallRest: [
    "Remove the wall: the two rooms become one, the rest of the wall between them stands free (Delete)",
    "Wand entfernen: Die beiden Räume werden einer, der Rest der Wand zwischen ihnen steht frei (Entf)",
  ],
  removeWall: ["Remove the wall: the two rooms become one (Delete)", "Wand entfernen: Die beiden Räume werden einer (Entf)"],
  removeFreePiece: ["Remove this piece of the free-standing wall (Delete)", "Dieses Stück der frei stehenden Wand entfernen (Entf)"],
  removePiece: [
    (a: string, b: string, rest: boolean) => `Remove: ${a} and ${b} become one room${rest ? ", the rest of the wall stands free" : ""} (Delete)`,
    (a: string, b: string, rest: boolean) => `Entfernen: ${a} und ${b} werden ein Raum${rest ? ", der Rest der Wand steht frei" : ""} (Entf)`,
  ],
  selectToOpen: ["select a wall or mark a piece of one to open it (O)", "eine Wand wählen oder ein Stück davon markieren, um sie zu öffnen (O)"],
  selectToWall: ["select a room line or mark a piece of a wall to make it a wall (W)", "eine Raumgrenze wählen oder ein Wandstück markieren, um daraus eine Wand zu machen (W)"],
  pointForDoor: ["point at a wall between two rooms for a door (D)", "für eine Tür auf eine Wand zwischen zwei Räumen zeigen (D)"],
  pointForWall: ["point inside the apartment to start a wall there (W)", "in die Wohnung zeigen, um dort eine Wand zu beginnen (W)"],
  wallsStopHere: ["the walls stop here", "die Wände lassen sich hier nicht weiter verschieben"],

  // ── a piece of furniture's chips ──
  selectedPiece: ["The selected piece of furniture", "Das gewählte Möbelstück"],
  turnPiece: ["Turn clockwise (R; Shift+R the other way)", "Im Uhrzeigersinn drehen (R; Umschalt+R andersherum)"],
  flipPiece: ["Flip left to right (F; Shift+F top to bottom)", "Seitlich spiegeln (F; Umschalt+F von oben nach unten)"],
  removeThePiece: ["Remove the piece (Delete)", "Möbelstück entfernen (Entf)"],
  programPlaces: [(room: string) => `Let the program place ${room}`, (room: string) => `Vom Möblierungsprogramm stellen lassen: ${room}`],

  // ── the label at the pointer ──
  wallsCount: [(n: number) => `${n} walls`, (n: number) => `${n} Wände`],
  roomsCount: [(n: number) => `${n} rooms`, (n: number) => `${n} Räume`],
  stops: [(why: string) => `stops: ${why}`, (why: string) => `Halt: ${why}`],
  oneMoreStep: [(what: string) => `one more step and ${what}`, (what: string) => `ein Schritt weiter: ${what}`],
  wide: [(room: string, width: string) => `${room} ${width} wide`, (room: string, width: string) => `${room} ${width} breit`],
  legs: [(parts: readonly string[]) => parts.join(", then "), (parts: readonly string[]) => parts.join(", dann ")],
  pushesAlong: [(rooms: string) => `pushes ${rooms} along`, (rooms: string) => `schiebt mit: ${rooms}`],
  dragRoom: ["drag to move the room, the others make place", "ziehen, um den Raum zu verschieben; die anderen machen Platz"],
  stretchTip: [
    (length: string) => `${length} of the wall · drag it across to move it on its own, or open it (O), a door (D)`,
    (length: string) => `${length} der Wand · quer ziehen, um das Stück allein zu verschieben, oder öffnen (O), Tür (D)`,
  ],
  doorWidth: [(width: string) => `door ${width}`, (width: string) => `Tür ${width}`],
  roomLine: ["room line", "Raumgrenze"],
  closesRoom: [(area: string) => `closes a room of ${area}`, (area: string) => `schließt einen Raum von ${area}`],
  closesRooms: [
    (areas: readonly string[]) => `closes ${areas.length} rooms: ${areas.join(" and ")}`,
    (areas: readonly string[]) => `schließt ${areas.length} Räume: ${areas.join(" und ")}`,
  ],
  endsFree: ["ends free", "endet frei"],
  onTheWall: ["on the wall: drag on to cross it", "auf der Wand: weiterziehen, um sie zu kreuzen"],
  clickCornerEnter: ["click a corner · Enter ends", "Ecke klicken · Eingabe beendet"],
  moveToDraw: ["move to draw · click a corner", "bewegen, um zu zeichnen · Ecke klicken"],
  dragToDraw: ["drag to draw a wall (with Shift a room line)", "ziehen, um eine Wand zu zeichnen (mit Umschalt eine Raumgrenze)"],
  wallGoes: ["the wall goes", "die Wand entfällt"],

  // ── the walls level: the walls between the apartments ──
  refusedByServer: ["refused by the server", "vom Server abgelehnt"],
  wallBetween: [(a: string, b: string) => `the wall between ${a} and ${b}`, (a: string, b: string) => `die Wand zwischen ${a} und ${b}`],
  anApartmentWall: ["an apartment wall", "eine Wohnungstrennwand"],
  wallSplit: [(wall: string) => `${wall} split`, (wall: string) => `${wall} geteilt`],
  wallMoved: [
    (wall: string, steps: number, metres: number) => `${wall} moved ${steps} step${steps === 1 ? "" : "s"} (${m3(metres, false)} m)`,
    (wall: string, steps: number, metres: number) => `${wall} um ${steps} ${plural(steps, "Rasterschritt", "Rasterschritte")} verschoben (${m3(metres, true)} m)`,
  ],
  becomesType: [(apartment: string, type: string) => `${apartment} becomes a ${type}`, (apartment: string, type: string) => `${apartment} erhält den Typ ${aptType(type, "de")}`],
  entranceMoved: [(apartment: string) => `the entrance of ${apartment} moved`, (apartment: string) => `der Eingang von ${apartment} verschoben`],
  /** an apartment's second label line on the walls level: its type and its area */
  apartmentLabel: [
    (type: string, area: number | null) => `${type}${area !== null ? ` · ${area.toFixed(1)} m²` : ""}`,
    (type: string, area: number | null) => `${aptType(type, "de")}${area !== null ? ` · ${num(area, 1, "de")} m²` : ""}`,
  ],
  apartmentWallsNote: [(step: string) => `apartment walls: ${step}`, (step: string) => `Wohnungstrennwände: ${step}`],
  backToLastAllowed: [(why: string) => `back to the last step allowed: ${why}`, (why: string) => `zurück zum letzten zulässigen Schritt: ${why}`],
  wallsOf: [(sid: string) => `Walls of ${sid}`, (sid: string) => `Wände von ${sid}`],
  selectedApartmentWall: ["The selected apartment wall", "Die gewählte Wohnungstrennwand"],
  changeTypeOf: [(apartment: string) => `Change the type of ${apartment}`, (apartment: string) => `Typ von ${apartment} ändern`],
  supportMidFacade: ["support mid-facade", "Auflager in Fassadenmitte"],
  takeOutTitle: [
    "Take the interior out (Delete): the apartment stays, empty, and the next run of Apartments places it again",
    "Grundriss herausnehmen (Entf): Die Wohnung bleibt leer bestehen, der nächste Durchlauf von Wohnungen setzt wieder einen ein",
  ],
  takeOut: ["Take the interior out", "Grundriss herausnehmen"],
  typeOf: [(apartment: string) => `The type of ${apartment}`, (apartment: string) => `Typ von ${apartment}`],
  typeListHead: [(apartment: string) => `${apartment}: the type (ranges as information)`, (apartment: string) => `${apartment}: Typ (Flächenspannen zur Information)`],
  typesBeingRead: ["the mix's types are being read …", "die Typen des Wohnungsmix werden gelesen …"],
  notAllowed: [(why: string) => `not allowed: ${why}`, (why: string) => `nicht zulässig: ${why}`],
  asking: ["asking …", "Anfrage läuft …"],
  entranceOf: [(apartment: string) => `the entrance of ${apartment}`, (apartment: string) => `der Eingang von ${apartment}`],
  noPlaceForEntrance: [
    "no place for the entrance here: along its wall to the core or the corridor",
    "hier kein Platz für den Eingang: nur entlang seiner Wand zum Kern oder zum Flur",
  ],
  movingApartmentWalls: ["Moving apartment walls", "Wohnungstrennwände verschieben"],
  nothingChangedYet: ["nothing changed yet", "noch nichts geändert"],
  askingServer: ["asking the server …", "Server wird gefragt …"],
  nothingChanged: ["nothing changed", "nichts geändert"],
  discardSteps: ["Throw these steps away", "Diese Schritte verwerfen"],
  saveSubdivisionTitle: [
    (sid: string) => `Save as a new subdivision from ${sid}; ${sid} stays as it is (Ctrl+S)`,
    (sid: string) => `Als neue Aufteilung aus ${sid} speichern; ${sid} bleibt unverändert (Strg+S)`,
  ],
  saveSubdivision: ["Save as new subdivision", "Als neue Aufteilung speichern"],
  notDone: [(why: string) => `Not done: ${why}.`, (why: string) => `Nicht ausgeführt: ${why}.`],
  toEnter: [(how: string) => `To enter an apartment, ${how}.`, (how: string) => `Wohnung betreten: ${how}.`],

  // ── the studio's one undo ──
  nothingToUndo: ["Nothing to undo", "Nichts rückgängig zu machen"],
  nothingToRedo: ["Nothing to redo", "Nichts zu wiederholen"],
  cannotUndo: [(what: string, why: string) => `Cannot undo ${what}: ${why}`, (what: string, why: string) => `Rückgängig nicht möglich (${what}): ${why}`],
  cannotRedo: [(what: string, why: string) => `Cannot redo ${what}: ${why}`, (what: string, why: string) => `Wiederholen nicht möglich (${what}): ${why}`],
  undone: [(what: string) => `Undone: ${what}`, (what: string) => `Rückgängig gemacht: ${what}`],
  redone: [(what: string) => `Redone: ${what}`, (what: string) => `Wiederholt: ${what}`],
  subdivisionBeingChosen: ["a subdivision is being chosen", "eine Aufteilung wird gerade gewählt"],
  madeOnOtherBuilding: [
    (on: string | null, inUse: string) => `it was made on building ${on}, and building ${inUse} is in use now`,
    (on: string | null, inUse: string) => `die Änderung entstand an Gebäude ${on}, verwendet wird jetzt Gebäude ${inUse}`,
  ],
  subdivisionNotOpened: [(sid: string) => `subdivision ${sid} could not be opened`, (sid: string) => `Aufteilung ${sid} konnte nicht geöffnet werden`],

  // ── moving the apartment outlines in Floor ──
  notInFloor: ["not in Floor", "nicht im Schritt Geschoss"],
  chooseOptionFirst: [
    "Choose an option first: its outlines can be moved once it is the subdivision in use",
    "Zuerst eine Variante wählen: Ihre Umrisse lassen sich verschieben, sobald sie die verwendete Aufteilung ist",
  ],
  somethingRunning: [
    "Something is running: wait for it or stop it, then move the outlines",
    "Es läuft eine Berechnung: abwarten oder anhalten, dann die Umrisse verschieben",
  ],
  outlineLine: [
    (sid: string, option: string | null) =>
      `${option ? `Moving the outlines of ${sid}, the subdivision in use (option ${option} is edited once it is chosen)` : `Moving the outlines of ${sid}`}: drag a wall between two apartments; Ctrl+Z takes a step back; Done or Esc saves them as a new subdivision.`,
    (sid: string, option: string | null) =>
      `${option ? `Die Umrisse von ${sid}, der verwendeten Aufteilung, werden verschoben (Variante ${option} wird bearbeitet, sobald sie gewählt ist)` : `Die Umrisse von ${sid} werden verschoben`}: eine Wand zwischen zwei Wohnungen ziehen; Strg+Z geht einen Schritt zurück; „Fertig“ oder Esc speichert sie als neue Aufteilung.`,
  ],

  // ── the try-out page of the editor ──
  tryOut: ["Plan editor try-out", "Grundrisseditor zum Ausprobieren"],
  tryOutIntro: [
    "Open a project to try the new editing on it. Use a copy of your project: a saved variant is written into the project you open.",
    "Öffnen Sie ein Projekt, um die neue Bearbeitung daran auszuprobieren. Verwenden Sie eine Kopie Ihres Projekts: Eine gespeicherte Variante wird in das geöffnete Projekt geschrieben.",
  ],
  readingProjects: ["Reading the projects …", "Projekte werden gelesen …"],
  noProjectYet: ["No project yet.", "Noch kein Projekt."],
  otherProjects: ["Other projects", "Andere Projekte"],
  openingFolder: [(folder: string) => `Opening ${folder} …`, (folder: string) => `${folder} wird geöffnet …`],
  noSubdivisionChosen: [
    "the project has no subdivision chosen yet: choose one in the studio first",
    "im Projekt ist noch keine Aufteilung gewählt: zuerst im Studio eine wählen",
  ],
  noBuildingInputs: ["the project has no building inputs", "das Projekt hat keine Eingaben zum Gebäude"],
  beingMeasuredMark: [" (being measured)", " (werden gemessen)"],
  notMeasuredJobs: [
    (n: number) => `; ${n} could not be measured: see their jobs`,
    (n: number) => `; ${n} ${plural(n, "konnte", "konnten")} nicht gemessen werden: siehe die zugehörigen Aufträge`,
  ],
  measuredAccepted: ["; measured and accepted", "; gemessen und übernommen"],
  savedNote: [(variant: string, summary: string) => `${variant} saved: ${summary}`, (variant: string, summary: string) => `${variant} gespeichert: ${summary}`],
  notMeasured: [(variant: string) => `${variant} could not be measured: see its job`, (variant: string) => `${variant} konnte nicht gemessen werden: siehe den zugehörigen Auftrag`],
  acceptedFor: [(variant: string, apartment: string) => `${variant} accepted for ${apartment}`, (variant: string, apartment: string) => `${variant} für ${apartment} übernommen`],
  insideHint: [
    (apartment: string) => `Inside ${apartment}: click an object for what it offers, drag walls, doors and furniture, drag on the floor to draw walls (Shift: room lines; W: a click per corner); Esc leaves.`,
    (apartment: string) => `In ${apartment}: ein Objekt anklicken für das, was es anbietet; Wände, Türen und Möbel ziehen; auf der Fläche ziehen, um Wände zu zeichnen (Umschalt: Raumgrenzen; W: ein Klick je Ecke); Esc verlässt die Wohnung.`,
  ],
  outsideHint: [
    "Drag the walls between apartments to move them; double-click an apartment (or select it and press Enter) to edit its plan.",
    "Wände zwischen Wohnungen ziehen, um sie zu verschieben; Doppelklick auf eine Wohnung (oder wählen und Eingabe drücken), um ihren Grundriss zu bearbeiten.",
  ],
  studioLinkTitle: ["The design studio", "Zum Design Studio"],
  studioLink: ["studio", "Studio"],
  previewOf: [(variant: string) => `preview ${variant}`, (variant: string) => `Vorschau ${variant}`],
  acceptTitle: [(variant: string, apartment: string) => `Accept ${variant} for ${apartment}`, (variant: string, apartment: string) => `${variant} für ${apartment} übernehmen`],
  accept: ["Accept", "Übernehmen"],
  showAcceptedAgain: ["Show the accepted design again", "Wieder den übernommenen Entwurf zeigen"],
  closeLink: ["close", "schließen"],
  draftTitle: [
    "Your edit of this apartment is kept as a draft: enter it again to go on",
    "Ihre Bearbeitung dieser Wohnung bleibt als Zwischenstand erhalten: erneut betreten, um fortzufahren",
  ],
  draft: ["draft", "Zwischenstand"],
  loadingDesigns: ["Loading designs …", "Entwürfe werden geladen …"],
  noDesignYet: [
    "No apartment has a design yet: double-click one to start it as one room.",
    "Noch hat keine Wohnung einen Entwurf: Ein Doppelklick auf eine Wohnung beginnt ihn als einen Raum.",
  ],
});
