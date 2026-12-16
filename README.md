# VANTALINE

A browser 5v5 arena shooter set in a rain-soaked neon city at night. Built with Three.js, no build step.

**Play:** https://abdulloh-apex.github.io/gg/

## Match
- 5 vs 5, bots fill every empty slot
- First team to win 7 rounds
- Win a round by wiping the other team or capturing the central Uplink (it comes online 10 s into the round)

## Controls
| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse | Aim / shoot (right mouse: aim down sights) |
| Shift | Sprint |
| Ctrl / C | Crouch, slide while sprinting |
| Space | Jump, wall-run (jump next to a wall), wall-jump |
| Q | Agent ability |
| R | Reload |
| Tab | Scoreboard |
| Esc | Pause |

## Agents
| Agent | Role | Ability | Weapon |
| --- | --- | --- | --- |
| Kestrel | Skirmisher | Grapple Line | Wasp SMG |
| Halden | Sentinel | Bulwark shield wall | Breaker shotgun |
| Vesna | Infiltrator | Phase Step (9 m blink) | Lancer marksman rifle |
| Orrin | Recon | Echo Pulse (reveals enemies) | Arbiter burst rifle |
| Wren | Medic | Mend Field (team heal) | Corsair carbine |
| Torq | Demolition | Arc Charge (grenade) | Hammer LMG |

## Progression
- **Ranks**: Rookie, Operative, Specialist, Vanguard, Elite, Paragon (three divisions each), then Zenith. Wins earn rating points (more for top scores and on Hard); close losses cost less.
- **Levels & credits**: every match pays XP and credits.
- **Armory**: buy weapon skins and agent styles with credits. Some skins unlock only by reaching Vanguard or Paragon, or by a 7-day daily streak.
- **Daily challenge**: a new challenge every day, with a streak counter.

Progress is saved in your browser (localStorage).

## Run locally
Any static server works, for example:

```
python3 -m http.server 8080
```

then open http://localhost:8080. URL options: `?quality=0|1|2` (low/medium/high).
