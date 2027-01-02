// What the User Guide shows: per tool the steps on its page and the pictures taken. The numbers on a picture are the
// places in the list of marks; the tool's page in docs/guide explains them in the same order.
const LAYOUT = "http://127.0.0.1:8773/api/app";

export default {
  async home(p) {
    await p.go();
    await p.shot("home", [["=Design Studio", -14], ["THE TOOLS INSIDE THE STUDIO", -14], ["=Start all", -2, -22], ["=Model services", 120], ["=Apps", 50], ["=Computer", 90], ["Light or dark", -4, 24], ["=EN", 2, 26]]);
  },

  async archive(p) {
    await p.go();
    await p.shot("archive-explore", [["=Explore", 0, -14], ["The archive", 100], [[690, 100]], [[1010, 210]], [[700, 620]], ["=Performance", 135]]);
    await p.click("Daylight 84");
    await p.shot("archive-measure", [["Daylight 84", 90], [[722, 600]], [[120, 340]]]);
    await p.click("=Match an outline"); await p.until("the matches", "/same outline/.test(document.body.innerText)", 60); await p.sleep(3000);
    await p.shot("archive-match", [["=Draw outline", -6, -22], ["=Shapes", 20, -22], [[830, 212]], [[632, 180]], ["=Search", 2, -18], ["=Same outline", 120], ["=Stretched to fit", 130]]);
  },

  async mix(p) {
    await p.go();
    await p.shot("mix-start", [["1 · Building", 130], ["=Outline", -6], ["=Cores", -6], ["=Supports", -6], ["2 · Target mix", 165], [[16, 645]], ["=Generate", -30]]);
    await p.click("=Generate");
    await p.until("the options", "/\\d+ options, ranked/i.test(document.body.innerText)", 120); await p.sleep(5000);
    await p.shot("mix-result", [[[760, 200]], ["The option on the canvas", 225], ["Mix match", 100], ["Furnishable", 115, -21], ["Shape", 80, -21], ["Structure", 100, -21], [[1385, 778]], [[500, 823]]]);
  },

  async layout(p, flags) {
    const state = async () => (await fetch(`${LAYOUT}/state`)).json();
    const post = (route, body) => fetch(`${LAYOUT}/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const before = await state();
    if (before.designs.length && !flags.includes("--clear-layout")) throw new Error("someone's designs are on the Layout Generator's page; run with --clear-layout to replace them");
    await p.go();
    await p.shot("layout-start", [["=Draw outline", 40, -24], ["=Shapes", 30, -24], ["=Support points", 60, -24], ["=Suggest", 36, -24], [[50, 187]], ["=Generate", -30], [[951, 392], 24], [[640, 300], -24]]);
    try {
      await p.click("Generate");
      await p.until("the run", `fetch("/api/app/state").then((r) => r.json()).then((s) => s.designs.length >= 10 && !s.drawing)`, 240);
      await p.until("the processing", "!/drawn, processing|Drawing \\d/.test(document.body.innerText)", 120); await p.sleep(3000);
      await p.click([65, 245]); await p.sleep(3000); // the first design in the list
      await p.shot("layout-result", [[[230, 126]], [[120, 250]], ["Not valid", 105], [[412, 237]], [[665, 330]], ["Where the area goes", 195], ["=Performance", 135]]);
    } finally {
      await post("stop", {}).catch(() => {});
      await post("reset", { outline: before.outline });
    }
  },

  async furnisher(p) {
    await p.go();
    await p.shot("furnisher-start", [["=Archive", 80], ["=Draw", 85], ["Furnishing rules", 130], ["=Select", 2, -18], [[905, 420]], [[1332, 176]], [[1370, 296]]]);
    await p.click([890, 250]);
    await p.shot("furnisher-room", [[[905, 262]], [[1325, 232]], [[1330, 310]], ["WHAT DOES NOT FIT", 150]]);
  },

  async structure(p) {
    await p.go();
    await p.shot("structure-check", [["=Draw and check", 0, -14], ["1 · Building", 130], ["2 · Walls", 130], [[540, 195]], ["Compact", -14], ["The building", 130], [[1360, 628]], ["Deflection", 90]]);
    await p.click("=Ask the model"); await p.until("the model's pick", "/NEXT TO ADD/i.test(document.body.innerText)", 60); await p.sleep(2000);
    await p.shot("structure-ask", [["=Ask the model", 100, -18], [[1152, 546]], [[540, 221]], ["=Add it", -6, -16], ["Show the next best", -8, -16], ["=Keep adding", -14]]);
  },
};
