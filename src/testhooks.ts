// Hooks for the emulator smoke test and store screenshots.
import { core } from "./kit/core";
import { go, wait } from "./kit/ui";
import { titleScreen } from "./screens";

type W = Window & Record<string, any>;
async function until(f: () => boolean, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (f()) return true;
    await wait(100);
  }
  return false;
}
const text = () => (document.querySelector("#app .screen") as HTMLElement | null)?.innerText.slice(0, 400) ?? "";

export function installTestHooks(): void {
  const w = window as W;
  w.__g = {
    core,
    text,
    go: { title: () => go(titleScreen()) },
    /** Plays a rush with the autopilot (skill 0..1); stop after `secs` if > 0. */
    async autoRush(skill = 1, secs = 0) {
      w.__rush = null;
      go(titleScreen());
      await until(() => !!document.querySelector("#btn-start"));
      (document.querySelector("#btn-start") as HTMLElement).click();
      if (!(await until(() => !!w.__rush))) return "no rush";
      w.__rush.auto(skill);
      if (secs > 0) {
        await wait(secs * 1000);
        return JSON.stringify(w.__rush.state());
      }
      if (!(await until(() => !!document.querySelector("#btn-next"), 400000))) return "no report: " + text();
      await wait(600);
      return text();
    },
  };
}
