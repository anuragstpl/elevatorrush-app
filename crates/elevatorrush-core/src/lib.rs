//! Elevator Rush core: towers and their rushes (who turns up on which floor, going where),
//! lift speeds and capacities, scoring, coins and upgrades.
//!
//! Commands ([`Game::dispatch`]):
//! - `state` – tower, rush, coins, upgrades
//! - `start` – the [`Rush`]: floors, lifts, the people and when they arrive
//! - `finish {delivered, angry, total_wait}` – scores the rush and saves progress
//! - `double_coins` – a rewarded ad doubles the last rush's coins (once)
//! - `upgrade {id}`, `reset`

pub mod rng;

use rng::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const TOWERS: &[&str] = &[
    "Harbour Tower", "Lime Street House", "The Granary", "Northpoint", "Cobalt Plaza", "Juniper Court", "The Lantern",
    "Riverside Exchange", "Meridian", "Saffron Heights", "The Needle", "Skyline One",
];
pub const RUSHES: &[&str] = &["Morning rush", "Lunch rush", "Evening rush"];
pub const COSTS: [u32; 3] = [200, 450, 900];

#[derive(Serialize, Clone, Debug)]
pub struct Person {
    pub at: f64,
    pub from: u8,
    pub to: u8,
    pub look: u8,
}

#[derive(Serialize, Clone, Debug)]
pub struct Rush {
    pub tower: u32,
    pub tower_name: String,
    pub rush: u32,
    pub rush_name: String,
    pub floors: u8,
    pub lifts: u8,
    pub capacity: u8,
    /// Floors per second.
    pub speed: f64,
    /// Seconds the doors stay open at a stop.
    pub doors: f64,
    /// Seconds someone waits before giving up and taking the stairs.
    pub patience: f64,
    pub duration: f64,
    pub people: Vec<Person>,
    /// The express lift (upgrade) skips straight past the middle floors: index of that lift, if any.
    pub express: Option<u8>,
    pub start_clock: u32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct Save {
    pub version: u32,
    pub tower: u32,
    pub rush: u32,
    pub coins: u32,
    pub doors: u8,
    pub shaft: u8,
    pub express: u8,
    pub delivered: u32,
    pub last_coins: u32,
    pub last_doubled: bool,
}

pub struct Game {
    pub save: Save,
    pub current: Option<Rush>,
    dirty: bool,
}

pub fn make_rush(tower: u32, rush: u32, seed: u64, sv: &Save) -> Rush {
    let mut r = Rng::new(seed);
    let floors = (5 + tower).min(12) as u8;
    let lifts = (if tower >= 4 { 3 } else { 2 }) + sv.shaft.min(1);
    let duration = 80.0 + (tower as f64 * 4.0).min(40.0);
    // morning: mostly from the lobby up; lunch: all over; evening: mostly down to the lobby.
    // People turn up in small groups, and the middle of the rush is the busiest.
    let n = (34 + tower * 7 + rush * 4).min(110) as usize;
    let mut people = vec![];
    let top = floors as i64 - 1;
    let groups = (n / 2).max(1);
    let mut k = 0;
    while people.len() < n {
        // spread evenly through the rush (one group per slot, slots wrap if more are needed)
        let u = (((k % groups) as f64) + r.f()) / groups as f64;
        k += 1;
        let tau = std::f64::consts::TAU;
        let at = 2.0 + (u + 0.6 * (u * tau).sin() / tau).clamp(0.0, 1.0) * (duration - 14.0);
        let group = 1 + r.range(0, 2) as usize;
        let (from, to) = match rush {
            0 => {
                if r.chance(0.75) {
                    (0, r.range(1, top) as u8)
                } else {
                    (r.range(1, top) as u8, r.range(1, top) as u8)
                }
            }
            2 => {
                if r.chance(0.75) {
                    (r.range(1, top) as u8, 0)
                } else {
                    (r.range(0, top) as u8, r.range(0, top) as u8)
                }
            }
            _ => (r.range(0, top) as u8, r.range(0, top) as u8),
        };
        for g in 0..group.min(n - people.len()) {
            let to = if g > 0 && r.chance(0.5) { r.range(0, top) as u8 } else { to };
            let to = if to == from { (from + 1 + r.range(0, top - 1) as u8) % floors } else { to };
            people.push(Person { at: at + g as f64 * 0.4, from, to, look: r.range(0, 7) as u8 });
        }
    }
    people.sort_by(|a, b| a.at.partial_cmp(&b.at).unwrap());
    Rush {
        tower,
        tower_name: TOWERS[(tower as usize - 1) % TOWERS.len()].to_string(),
        rush,
        rush_name: RUSHES[rush as usize % 3].to_string(),
        floors,
        lifts,
        capacity: 6 + (tower / 4).min(3) as u8,
        speed: 1.3,
        doors: 1.6 - 0.3 * sv.doors as f64,
        patience: (26.0 - tower as f64 * 0.8).max(16.0),
        duration,
        people,
        express: if sv.express > 0 { Some(0) } else { None },
        start_clock: [8 * 60 + 30, 12 * 60 + 15, 17 * 60 + 20][rush as usize % 3],
    }
}

impl Game {
    pub fn load(json: Option<&str>) -> Game {
        let mut save: Save = json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        if save.tower == 0 {
            save.tower = 1;
        }
        save.version = 1;
        Game { save, current: None, dirty: false }
    }
    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.save).unwrap()
    }
    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }
    fn state(&self) -> Value {
        let sv = &self.save;
        let up = |id: &str, name: &str, perk: &str, lvl: u8, max: u8, cost: Option<u32>| json!({ "id": id, "name": name, "perk": perk, "level": lvl, "max": max, "cost": if lvl >= max { None } else { cost } });
        json!({
            "tower": sv.tower,
            "towerName": TOWERS[(sv.tower as usize - 1) % TOWERS.len()],
            "rush": sv.rush,
            "rushName": RUSHES[sv.rush as usize % 3],
            "coins": sv.coins,
            "delivered": sv.delivered,
            "towersTotal": TOWERS.len(),
            "upgrades": [
                up("doors", "Faster doors", "Lifts load quicker at every stop", sv.doors, 3, COSTS.get(sv.doors as usize).copied()),
                up("shaft", "Fourth shaft", "One more lift in every tower", sv.shaft, 1, Some(600)),
                up("express", "Express lift", "Lift A runs at double speed", sv.express, 1, Some(450)),
            ],
        })
    }

    pub fn dispatch(&mut self, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "state" => Ok(self.state()),
            "start" => {
                let (t, rr) = (self.save.tower, self.save.rush);
                let rush = make_rush(t, rr, 7703 * t as u64 + 101 * rr as u64 + 5, &self.save);
                let v = serde_json::to_value(&rush).unwrap();
                self.current = Some(rush);
                Ok(v)
            }
            "finish" => {
                let rush = self.current.take().ok_or("No rush")?;
                let total = rush.people.len() as u32;
                let num = |k: &str| a.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0);
                let delivered = (num("delivered") as u32).min(total);
                let angry = (num("angry") as u32).min(total);
                let total_wait = num("total_wait").min(total as f64 * rush.patience);
                let longest = num("longest").min(rush.patience);
                let avg = if delivered > 0 { total_wait / delivered as f64 } else { 0.0 };
                let happy = if delivered + angry > 0 { delivered as f64 / (delivered + angry) as f64 } else { 0.0 };
                let passed = happy >= 0.75 && delivered * 10 >= total * 6;
                let coins = delivered * 3 + if angry == 0 { 50 } else { 0 } + ((rush.patience - avg).max(0.0) * 2.0) as u32;
                let sv = &mut self.save;
                sv.coins += coins;
                sv.delivered += delivered;
                sv.last_coins = coins;
                sv.last_doubled = false;
                let mut new_tower = false;
                if passed {
                    sv.rush += 1;
                    if sv.rush >= 3 {
                        sv.rush = 0;
                        sv.tower += 1;
                        new_tower = true;
                    }
                }
                self.dirty = true;
                Ok(json!({
                    "tower": rush.tower, "towerName": rush.tower_name, "rushName": rush.rush_name, "delivered": delivered,
                    "angry": angry, "total": total, "avgWait": avg.round(), "longest": longest.round(), "happy": (happy * 100.0).round(),
                    "passed": passed, "coins": coins, "totalCoins": self.save.coins, "newTower": new_tower,
                    "next": format!("{} · {}", RUSHES[self.save.rush as usize % 3], TOWERS[(self.save.tower as usize - 1) % TOWERS.len()]),
                }))
            }
            "double_coins" => {
                if self.save.last_doubled || self.save.last_coins == 0 {
                    return Err("Nothing to double".into());
                }
                self.save.coins += self.save.last_coins;
                self.save.last_doubled = true;
                self.dirty = true;
                Ok(json!({ "coins": self.save.last_coins * 2, "totalCoins": self.save.coins }))
            }
            "upgrade" => {
                let id = a.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let sv = &mut self.save;
                let door_cost = COSTS.get(sv.doors as usize).copied().unwrap_or(0);
                let (lvl, max, cost) = match id {
                    "doors" => (&mut sv.doors, 3u8, door_cost),
                    "shaft" => (&mut sv.shaft, 1, 600),
                    "express" => (&mut sv.express, 1, 450),
                    _ => return Err("Unknown upgrade".into()),
                };
                if *lvl >= max {
                    return Err("Already done".into());
                }
                if sv.coins < cost {
                    return Err(format!("You need {cost} coins"));
                }
                sv.coins -= cost;
                *lvl += 1;
                self.dirty = true;
                Ok(self.state())
            }
            "reset" => {
                self.save = Save { tower: 1, version: 1, ..Default::default() };
                self.dirty = true;
                Ok(self.state())
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rushes_grow_and_make_sense() {
        let sv = Save::default();
        let a = make_rush(1, 0, 3, &sv);
        let b = make_rush(1, 0, 3, &sv);
        assert_eq!(serde_json::to_string(&a).unwrap(), serde_json::to_string(&b).unwrap());
        let c = make_rush(6, 1, 3, &sv);
        assert!(c.floors > a.floors && c.people.len() > a.people.len() && c.lifts > a.lifts);
        for r in [&a, &c] {
            for p in &r.people {
                assert_ne!(p.from, p.to);
                assert!(p.from < r.floors && p.to < r.floors);
            }
            assert!(r.people.windows(2).all(|w| w[0].at <= w[1].at));
        }
        // mornings start in the lobby, evenings end there
        let m = make_rush(5, 0, 9, &sv);
        assert!(m.people.iter().filter(|p| p.from == 0).count() * 2 > m.people.len());
        let e = make_rush(5, 2, 9, &sv);
        assert!(e.people.iter().filter(|p| p.to == 0).count() * 2 > e.people.len());
    }

    #[test]
    fn three_good_rushes_open_the_next_tower() {
        let mut g = Game::load(None);
        for _ in 0..3 {
            let r = g.dispatch("start", &json!({})).unwrap();
            let n = r["people"].as_array().unwrap().len();
            let out = g.dispatch("finish", &json!({"delivered": n, "angry": 0, "total_wait": n as f64 * 10.0})).unwrap();
            assert_eq!(out["passed"], true);
        }
        assert_eq!(g.save.tower, 2);
        assert_eq!(g.save.rush, 0);
        assert!(g.save.coins > 150);
        // a poor rush repeats
        let r = g.dispatch("start", &json!({})).unwrap();
        let n = r["people"].as_array().unwrap().len();
        let out = g.dispatch("finish", &json!({"delivered": n / 3, "angry": n / 2})).unwrap();
        assert_eq!(out["passed"], false);
        assert_eq!(g.save.rush, 0);
    }

    #[test]
    fn double_once_and_upgrades() {
        let mut g = Game::load(None);
        g.dispatch("start", &json!({})).unwrap();
        g.dispatch("finish", &json!({"delivered": 10, "angry": 0, "total_wait": 50})).unwrap();
        let before = g.save.coins;
        g.dispatch("double_coins", &json!({})).unwrap();
        assert!(g.save.coins > before);
        assert!(g.dispatch("double_coins", &json!({})).is_err());
        g.save.coins = 5000;
        g.dispatch("upgrade", &json!({"id": "shaft"})).unwrap();
        g.dispatch("upgrade", &json!({"id": "express"})).unwrap();
        let r = g.dispatch("start", &json!({})).unwrap();
        assert_eq!(r["lifts"], 3);
        assert_eq!(r["express"], 0);
        assert!(g.dispatch("upgrade", &json!({"id": "shaft"})).is_err());
    }

    #[test]
    fn save_round_trips() {
        let mut g = Game::load(None);
        g.save.tower = 4;
        let h = Game::load(Some(&g.to_json()));
        assert_eq!(h.save.tower, 4);
        assert_eq!(Game::load(Some("~")).save.tower, 1);
    }
}
