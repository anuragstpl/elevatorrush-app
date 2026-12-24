// Elevator Rush: title, the rush (send lifts to the floors where people wait), results with
// upgrades, settings.
import titleSvg from "./title.svg.txt?raw";
import { afterRound } from "./kit/adplan";
import { core } from "./kit/core";
import { icon } from "./kit/icons";
import { Loop, Stage, rr } from "./kit/loop";
import { keepAwake, rewardedReady, showRewarded } from "./kit/native";
import { askIfDue, noteGoodMoment } from "./kit/review";
import { settingsScreen } from "./kit/settings";
import { sfx, vibrate } from "./kit/sound";
import { go, h, sheet, svg, toast, type Screen } from "./kit/ui";

interface Person {
  at: number;
  from: number;
  to: number;
  look: number;
}
interface Rush {
  tower: number;
  tower_name: string;
  rush: number;
  rush_name: string;
  floors: number;
  lifts: number;
  capacity: number;
  speed: number;
  doors: number;
  patience: number;
  duration: number;
  people: Person[];
  express: number | null;
  start_clock: number;
}
interface Upgrade {
  id: string;
  name: string;
  perk: string;
  level: number;
  max: number;
  cost: number | null;
}
interface State {
  tower: number;
  towerName: string;
  rush: number;
  rushName: string;
  coins: number;
  delivered: number;
  towersTotal: number;
  upgrades: Upgrade[];
}
interface Result {
  tower: number;
  towerName: string;
  rushName: string;
  delivered: number;
  angry: number;
  total: number;
  avgWait: number;
  longest: number;
  happy: number;
  passed: boolean;
  coins: number;
  totalCoins: number;
  newTower: boolean;
  next: string;
}

const err = (e: unknown) => toast(String((e as Error).message || e));
const LIFT_COLORS = ["#F27935", "#147F7A", "#F2C14E", "#7B5BD6"];
const FLOOR_COLORS = ["#E04F5F", "#3B7DD8", "#1FA6A0", "#F2C14E", "#7B5BD6", "#E07B39"];
const SKIN = ["#F6C9A0", "#8C5A3C", "#E8B68C", "#C08A62", "#F3D2B3", "#6B4226", "#FFDBAC", "#A0522D"];
const floorName = (f: number) => (f === 0 ? "L" : String(f));

// ---- Title -----------------------------------------------------------------------------

export function titleScreen(): Screen {
  let root: HTMLElement;
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen", style: { paddingTop: "0" } });
      return root;
    },
    async mounted() {
      const st = await core<State>("state").catch(() => null);
      root.append(
        h("div", { class: "title-art", style: { position: "relative" } }, svg(titleSvg), h("button", { class: "icon-btn", "aria-label": "Settings", html: icon.gear, style: { position: "absolute", right: "16px", top: "calc(var(--top) + 12px)" }, onclick: () => go(settings()) })),
        h("h1", { class: "big-title", style: { marginTop: "16px" }, html: "ELEVATOR<br><em>RUSH</em>" }),
        h("p", { class: "muted", style: { fontSize: "17px", marginTop: "8px" } }, "Run the lifts in a busy tower. Nobody waits too long, nobody rides the wrong way."),
        h("div", { class: "spacer" }),
        h("div", { class: "col" }, h("button", { class: "btn primary wide", id: "btn-start", onclick: () => (sfx.tap(), startRush()) }, `${st?.rushName ?? "Morning rush"} · ${st?.towerName ?? "Harbour Tower"}`), h("button", { class: "btn wide", onclick: () => go(upgradesScreen()) }, `Towers · ${st?.tower ?? 1} of ${st?.towersTotal ?? 12} · ${st?.coins ?? 0} coins`)),
      );
    },
    back: () => false,
  };
}

function settings(): Screen {
  return settingsScreen({
    about: "Elevator Rush is a game about running the lifts in a busy office tower. It is free and shows ads from Google AdMob.",
    privacy: "anuragstpl.github.io/elevatorrush/privacy",
    onReset: async () => void (await core("reset")),
    back: () => go(titleScreen()),
    backIcon: icon.back,
  });
}

async function startRush(): Promise<void> {
  try {
    go(rushScreen(await core<Rush>("start")));
  } catch (e) {
    err(e);
  }
}

// ---- The rush --------------------------------------------------------------------------

interface Waiting {
  to: number;
  waited: number;
  look: number;
}
interface Lift {
  y: number;
  target: number | null;
  riders: Waiting[];
  door: number;
  manual: boolean;
}

export function rushScreen(r: Rush): Screen {
  let clock = 0;
  let next = 0;
  const floors: Waiting[][] = Array.from({ length: r.floors }, () => []);
  const lifts: Lift[] = Array.from({ length: r.lifts }, () => ({ y: 0, target: null, riders: [], door: 0, manual: false }));
  let sel = 0;
  let delivered = 0;
  let angry = 0;
  let totalWait = 0;
  let longest = 0;
  let ended = false;
  let paused = false;
  let pops: Array<{ x: number; y: number; t: number; text: string; good: boolean }> = [];
  let stage: Stage;
  let loop: Loop;
  const els: Record<string, HTMLElement> = {};

  const geo = () => {
    const top = 16;
    const bottom = stage.h - 10;
    const fh = (bottom - top) / r.floors;
    const shaftW = Math.min(54, (stage.w * 0.5) / r.lifts - 8);
    const shaftX = (i: number) => stage.w - 10 - (r.lifts - i) * (shaftW + 8);
    const fy = (f: number) => bottom - (f + 1) * fh; // top of floor f
    return { top, bottom, fh, shaftW, shaftX, fy };
  };

  const send = (k: number, floor: number) => {
    const l = lifts[k];
    l.target = floor;
    l.manual = true;
    sfx.tick();
    els.hint.style.opacity = "0";
    // the next lift is selected for the next tap
    const idle = lifts.findIndex((x, i) => i !== k && x.target === null && x.riders.length === 0);
    sel = idle >= 0 ? idle : (k + 1) % lifts.length;
    drawLifts();
  };

  const tap = (e: PointerEvent) => {
    if (ended || paused) return;
    const p = stage.at(e);
    const g = geo();
    // a lift?
    for (let k = 0; k < lifts.length; k++) {
      const x = g.shaftX(k);
      if (p.x >= x && p.x <= x + g.shaftW) {
        const f = Math.max(0, Math.min(r.floors - 1, Math.floor((g.bottom - p.y) / g.fh)));
        const ly = g.fy(lifts[k].y);
        if (p.y >= ly - 4 && p.y <= ly + g.fh + 4) {
          sel = k;
          sfx.soft();
          drawLifts();
          return;
        }
        send(k, f);
        return;
      }
    }
    // otherwise a floor: send the selected lift there
    const f = Math.floor((g.bottom - p.y) / g.fh);
    if (f >= 0 && f < r.floors) send(sel, f);
  };

  const liftLabel = (l: Lift) => {
    if (l.door > 0) return `Loading at ${floorName(Math.round(l.y))}`;
    if (l.target === null) return l.riders.length ? "Waiting" : "Idle";
    if (l.riders.length >= r.capacity) return `Full, to ${floorName(l.target)}`;
    return l.target > l.y ? `Going up · ${floorName(l.target)}` : `Going down · ${floorName(l.target)}`;
  };

  const drawLifts = () => {
    els.lifts.replaceChildren(
      ...lifts.map((l, k) =>
        h("button", { class: `lift ${k === sel ? "sel" : ""}`, style: { borderColor: LIFT_COLORS[k] }, onclick: () => ((sel = k), sfx.soft(), drawLifts()) }, h("b", {}, `Lift ${"ABCD"[k]}${r.express === k ? " ⚡" : ""}`), h("span", {}, `${liftLabel(l)} · ${l.riders.length}/${r.capacity}`)),
      ),
    );
  };

  const hud = () => {
    const m = r.start_clock + Math.floor(clock * 0.9);
    els.clock.textContent = `${r.tower_name.toUpperCase()} · ${Math.floor(m / 60) > 12 ? Math.floor(m / 60) - 12 : Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
    els.count.textContent = String(delivered);
    const happy = delivered + angry ? delivered / (delivered + angry) : 1;
    (els.mood.firstChild as HTMLElement).style.width = `${Math.round(happy * 100)}%`;
    let worst = -1;
    let wv = 0;
    floors.forEach((q, f) => q.forEach((w) => w.waited > wv && ((wv = w.waited), (worst = f))));
    els.moodText.textContent = wv > r.patience * 0.55 ? `Floor ${floorName(worst)} getting cross` : angry ? `${angry} took the stairs` : "Everyone's calm";
    els.moodText.style.color = wv > r.patience * 0.55 ? "var(--accent)" : "";
  };

  const end = async () => {
    if (ended) return;
    ended = true;
    loop.stop();
    keepAwake(false);
    try {
      const res = await core<Result>("finish", { delivered, angry, total_wait: totalWait, longest });
      await afterRound();
      go(resultsScreen(res));
    } catch (e) {
      err(e);
      go(titleScreen());
    }
  };

  const step = (dt: number) => {
    if (paused || ended) return draw();
    clock += dt;
    const g = geo();
    while (next < r.people.length && r.people[next].at <= clock) {
      const p = r.people[next++];
      floors[p.from].push({ to: p.to, waited: 0, look: p.look });
    }
    floors.forEach((q, f) => {
      for (const w of q) w.waited += dt;
      const gone = q.filter((w) => w.waited > r.patience);
      if (gone.length) {
        angry += gone.length;
        sfx.bad();
        vibrate(25);
        pops.push({ x: 60, y: g.fy(f) + g.fh / 2, t: 1, text: "Took the stairs!", good: false });
        floors[f] = q.filter((w) => w.waited <= r.patience);
      }
    });
    lifts.forEach((l, k) => {
      if (l.door > 0) {
        l.door -= dt;
        return;
      }
      if (l.target === null && l.riders.length) {
        // carry on to the nearest rider's floor
        l.target = l.riders.map((x) => x.to).sort((a, b) => Math.abs(a - l.y) - Math.abs(b - l.y))[0];
        l.manual = false;
      }
      if (l.target === null) return;
      const sp = r.speed * (r.express === k ? 2 : 1);
      const d = l.target - l.y;
      if (Math.abs(d) <= sp * dt) {
        l.y = l.target;
        const f = l.target;
        l.target = null;
        const out = l.riders.filter((x) => x.to === f);
        if (out.length) {
          delivered += out.length;
          for (const o of out) totalWait += o.waited;
          l.riders = l.riders.filter((x) => x.to !== f);
          sfx.coin();
          pops.push({ x: g.shaftX(k) + g.shaftW / 2, y: g.fy(f) + g.fh * 0.35, t: 1, text: `+${out.length}`, good: true });
        }
        const room = r.capacity - l.riders.length;
        const boarding = floors[f].splice(0, room);
        for (const b of boarding) longest = Math.max(longest, b.waited);
        l.riders.push(...boarding);
        l.door = r.doors * (out.length || boarding.length ? 1 : 0.3);
        if (boarding.length) sfx.bell();
        drawLifts();
      } else l.y += Math.sign(d) * sp * dt;
    });
    pops = pops.filter((p) => (p.t -= dt) > 0);
    if (Math.floor(clock * 3) !== Math.floor((clock - dt) * 3)) {
      hud();
      drawLifts();
    }
    const busy = floors.some((q) => q.length) || lifts.some((l) => l.riders.length);
    if ((clock >= r.duration && next >= r.people.length && !busy) || clock >= r.duration + 25) void end();
    draw();
  };

  const draw = () => {
    const c = stage.ctx;
    const g = geo();
    c.clearRect(0, 0, stage.w, stage.h);
    c.fillStyle = "#2A3B52";
    c.fillRect(0, 0, stage.w, stage.h);
    // floors
    for (let f = 0; f < r.floors; f++) {
      const y = g.fy(f);
      // the floor's back wall: alternating shades, a row of windows, the lobby warmer
      c.fillStyle = f === 0 ? "#3A3F52" : f % 2 ? "#2F425C" : "#2A3B52";
      c.fillRect(0, y, g.shaftX(0), g.fh);
      const winW = 30;
      const winH = Math.min(30, g.fh * 0.32);
      c.fillStyle = f === 0 ? "rgba(242,193,78,0.10)" : "rgba(180,210,255,0.07)";
      for (let x = 34; x + winW < g.shaftX(0) - 8; x += winW + 16) {
        rr(c, x, y + g.fh * 0.12, winW, winH, 3);
        c.fill();
      }
      c.strokeStyle = "#3E5574";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, y + g.fh);
      c.lineTo(stage.w, y + g.fh);
      c.stroke();
      c.fillStyle = "#8EA3BF";
      c.font = `800 ${Math.min(15, g.fh * 0.4)}px "Rubik", sans-serif`;
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillText(floorName(f), 8, y + g.fh / 2);
      // waiting people
      const q = floors[f];
      const pw = Math.min(26, (g.shaftX(0) - 40) / Math.max(6, q.length));
      q.forEach((w, i) => {
        const x = 30 + i * pw + pw / 2;
        const base = y + g.fh - 4;
        const s = Math.min(1.25, g.fh / 60);
        const cross = w.waited > r.patience * 0.55;
        c.fillStyle = SKIN[w.look % 8];
        c.beginPath();
        c.arc(x, base - 26 * s, 6 * s, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = FLOOR_COLORS[w.to % FLOOR_COLORS.length];
        rr(c, x - 6 * s, base - 20 * s, 12 * s, 18 * s, 4);
        c.fill();
        // destination tag
        c.fillStyle = cross ? "#E04F5F" : "#FFFFFF";
        rr(c, x - 9 * s, base - 50 * s, 18 * s, 15 * s, 4);
        c.fill();
        c.fillStyle = cross ? "#FFFFFF" : "#1E2A3A";
        c.font = `800 ${Math.round(11 * s)}px "Rubik", sans-serif`;
        c.textAlign = "center";
        c.fillText(floorName(w.to), x, base - 42 * s);
      });
    }
    // shafts and lifts
    lifts.forEach((l, k) => {
      const x = g.shaftX(k);
      c.fillStyle = "#1E2A3A";
      c.fillRect(x, 0, g.shaftW, stage.h);
      const y = g.fy(l.y);
      c.fillStyle = LIFT_COLORS[k];
      c.strokeStyle = k === sel ? "#FFFFFF" : "rgba(255,255,255,0.3)";
      c.lineWidth = k === sel ? 3 : 1.5;
      rr(c, x + 3, y + 3, g.shaftW - 6, g.fh - 6, 6);
      c.fill();
      c.stroke();
      if (l.door > 0) {
        c.fillStyle = "rgba(255,255,255,0.35)";
        c.fillRect(x + g.shaftW * 0.3, y + 6, g.shaftW * 0.4, g.fh - 12);
      }
      c.fillStyle = k === 1 || k === 3 ? "#fff" : "#1E2A3A";
      c.font = `800 13px "Rubik", sans-serif`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("ABCD"[k], x + g.shaftW / 2, y + g.fh * 0.35);
      c.font = `600 11px "Rubik", sans-serif`;
      c.fillText(`${l.riders.length}/${r.capacity}`, x + g.shaftW / 2, y + g.fh * 0.68);
      if (l.target !== null) {
        const ty = g.fy(l.target) + g.fh / 2;
        c.strokeStyle = LIFT_COLORS[k];
        c.setLineDash([5, 5]);
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x - 6, ty);
        c.lineTo(x - 2, ty);
        c.stroke();
        c.setLineDash([]);
        c.fillStyle = LIFT_COLORS[k];
        c.beginPath();
        c.moveTo(x - 2, ty);
        c.lineTo(x - 10, ty - 5);
        c.lineTo(x - 10, ty + 5);
        c.fill();
      }
    });
    for (const p of pops) {
      c.globalAlpha = Math.min(1, p.t);
      c.fillStyle = p.good ? "#2FBF71" : "#E04F5F";
      c.font = `800 15px "Rubik", sans-serif`;
      c.textAlign = "center";
      c.fillText(p.text, p.x + (p.good ? 0 : 50), p.y - (1 - p.t) * 24);
      c.globalAlpha = 1;
    }
  };

  const leave = () => {
    paused = true;
    void sheet(h("div", { class: "col" }, h("h2", {}, "Stop the lifts?"), h("p", { class: "muted" }, "This rush ends now and starts again next time.")), [
      { label: "Keep going", value: "stay", kind: "primary" },
      { label: "Stop", value: "stop" },
    ]).then((v) => {
      if (v === "stop") {
        ended = true;
        loop.stop();
        keepAwake(false);
        go(titleScreen());
      } else paused = false;
    });
    return true;
  };

  return {
    banner: false,
    render() {
      els.clock = h("div", { class: "eyebrow" }, "");
      els.count = h("b", { style: { fontSize: "24px", fontWeight: "900", lineHeight: "1" } }, "0");
      els.mood = h("div", { class: "timebar" }, h("i", { style: { width: "100%" } }));
      els.moodText = h("span", {}, "Everyone's calm");
      els.hint = h("div", { class: "hint" }, "Tap a floor to send the lift");
      els.lifts = h("div", { class: "lifts" });
      return h(
        "div",
        { class: "screen play" },
        h(
          "div",
          { class: "hud" },
          h("button", { class: "icon-btn", "aria-label": "Pause", html: icon.pause, onclick: leave }),
          h("div", { class: "grow" }, els.clock, h("div", { style: { fontWeight: "900", fontSize: "23px", lineHeight: "1" } }, r.rush_name)),
          h("div", { style: { textAlign: "right" } }, els.count, h("div", { class: "muted", style: { fontSize: "12px" } }, "delivered")),
        ),
        h("div", { class: "mood", style: { marginTop: "8px" } }, h("span", {}, "Mood"), els.mood, els.moodText),
        h("div", { class: "tower", onpointerdown: tap }, h("canvas", { "aria-label": "The tower" }), els.hint),
        els.lifts,
      );
    },
    mounted(root) {
      stage = new Stage(root.querySelector("canvas")!, () => draw());
      keepAwake(true);
      hud();
      drawLifts();
      setTimeout(() => (els.hint.style.opacity = "0"), 7000);
      loop = new Loop(step);
      loop.start();
      (window as unknown as Record<string, unknown>).__rush = {
        state: () => ({ clock, delivered, angry, waiting: floors.reduce((n, q) => n + q.length, 0), ended }),
        // autopilot: idle lifts go to the floor where people have waited longest
        auto: (skill = 1) => {
          const tick = () => {
            if (ended) return;
            lifts.forEach((l) => {
              if (l.target !== null || l.door > 0 || l.riders.length >= r.capacity) return;
              if (Math.random() > skill) return;
              const claimed = new Set(lifts.map((x) => x.target));
              let best = -1;
              let bv = -1;
              floors.forEach((q, f) => {
                if (!q.length || claimed.has(f)) return;
                const v = Math.max(...q.map((w) => w.waited)) + q.length * 2 - Math.abs(f - l.y);
                if (v > bv) ((bv = v), (best = f));
              });
              if (best >= 0 && (l.riders.length === 0 || Math.abs(best - l.y) < 3)) {
                l.target = best;
                l.manual = true;
              }
            });
            setTimeout(tick, 150);
          };
          tick();
        },
      };
    },
    leave() {
      loop?.stop();
      stage?.dispose();
    },
    back: leave,
  };
}

// ---- Results and upgrades --------------------------------------------------------------

function stat(v: string | number, label: string) {
  return h("div", { class: "stat" }, h("b", {}, String(v)), h("span", {}, label));
}

function upgradeList(st: State, after: () => void): HTMLElement {
  return h(
    "div",
    { class: "list" },
    st.upgrades.map((u) =>
      h(
        "div",
        { class: "item" },
        h("div", { class: "avatar", style: { background: u.id === "doors" ? "#147F7A" : u.id === "shaft" ? "#D9561A" : "#7B5BD6" } }, u.id === "doors" ? "D" : u.id === "shaft" ? "+" : "X"),
        h("div", { class: "grow" }, h("b", {}, u.name), h("div", { class: "muted", style: { fontSize: "13px" } }, u.perk)),
        u.cost == null
          ? h("span", { class: "chip" }, "Done")
          : h(
              "button",
              {
                class: "btn",
                style: { minHeight: "42px", padding: "0 12px" },
                disabled: st.coins < u.cost ? true : undefined,
                onclick: async () => {
                  try {
                    await core("upgrade", { id: u.id });
                    sfx.coin();
                    after();
                  } catch (e) {
                    err(e);
                  }
                },
              },
              String(u.cost),
            ),
      ),
    ),
  );
}

export function resultsScreen(r: Result): Screen {
  let root: HTMLElement;
  let coins = r.coins;
  const draw = async () => {
    const st = await core<State>("state");
    const dbl = h("button", {
      class: "btn reward wide",
      id: "btn-double",
      html: `${icon.ad} Watch an ad: double today's coins`,
      onclick: async () => {
        if (!rewardedReady()) return toast("No ad is ready yet. Try again in a moment.");
        if (await showRewarded()) {
          try {
            const d = await core<{ coins: number }>("double_coins");
            coins = d.coins;
            r.coins = -1;
            sfx.coin();
            void draw();
          } catch (e) {
            err(e);
          }
        }
      },
    });
    root.replaceChildren(
      h("div", { class: "report" }, h("div", { class: "eyebrow" }, r.passed ? `${r.rushName} cleared` : `${r.rushName} · ${r.towerName}`), h("h1", { html: `${r.delivered} people<br>to their floors` }), h("p", { style: { marginTop: "4px" } }, r.passed ? (r.newTower ? `Tower complete! Next: ${r.next}.` : `Longest wait ${r.longest} s. Next: ${r.next}.`) : `${r.angry} took the stairs. Keep three in four happy to move on.`)),
      h("div", { class: "stats", style: { marginTop: "12px" } }, stat(`${r.avgWait} s`, "average wait"), stat(`${r.happy}%`, "happy riders"), stat(`+${coins}`, "coins")),
      h("h3", { style: { margin: "14px 0 8px" } }, `Upgrades · ${st.coins} coins`),
      upgradeList(st, () => void draw()),
      h("div", { class: "spacer" }),
      h("div", { class: "col" }, r.coins > 0 ? dbl : "", h("button", { class: "btn primary wide", id: "btn-next", onclick: () => startRush() }, r.passed ? st.rushName : `Try the ${r.rushName.toLowerCase()} again`), h("button", { class: "btn wide", onclick: () => go(titleScreen()) }, "Lobby")),
    );
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted() {
      void draw();
      if (r.passed) {
        sfx.great();
        if (r.angry === 0) noteGoodMoment();
        askIfDue(5);
      }
    },
    back: () => (go(titleScreen()), true),
  };
}

export function upgradesScreen(): Screen {
  let root: HTMLElement;
  const draw = async () => {
    const st = await core<State>("state");
    root.replaceChildren(
      h("div", { class: "row", style: { marginBottom: "12px" } }, h("button", { class: "icon-btn", "aria-label": "Back", html: icon.back, onclick: () => go(titleScreen()) }), h("h2", { class: "grow" }, "Towers"), h("span", { class: "pill" }, `${st.coins} coins`)),
      h("div", { class: "card" }, h("div", { class: "eyebrow" }, "Now running"), h("h2", { style: { marginTop: "4px" } }, st.towerName), h("p", { class: "muted" }, `Tower ${st.tower} of ${st.towersTotal} · next up: ${st.rushName.toLowerCase()} · ${st.delivered} people delivered so far`)),
      h("h3", { style: { margin: "14px 0 8px" } }, "Upgrades"),
      upgradeList(st, () => void draw()),
    );
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted: () => void draw(),
    back: () => (go(titleScreen()), true),
  };
}
