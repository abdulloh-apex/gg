// Agent roster. All names, looks and abilities are original to VANTALINE.
export const AGENTS = {
  kestrel: {
    id: 'kestrel', name: 'KESTREL', role: 'Skirmisher', weapon: 'wasp', color: '#3ee0ff',
    bio: 'Ex-courier who learned the rooftops before the streets. Never stays where you saw her last.',
    ability: { id: 'grapple', name: 'GRAPPLE LINE', desc: 'Fire a hook up to 34 m and zip to the surface. Keeps your momentum.', cooldown: 7 },
    look: { suit: 0x1d222b, armor: 0x3c4656, accent: 0x0e7f8f, skin: 0x8a6650, trim: 0x111318 },
    design: 'kestrel', speedMul: 1.04, hp: 100, unlocked: true,
  },
  halden: {
    id: 'halden', name: 'HALDEN', role: 'Sentinel', weapon: 'breaker', color: '#ffb43a',
    bio: 'District security veteran. Carries a hard-light wall projector salvaged from a riot unit.',
    ability: { id: 'bulwark', name: 'BULWARK', desc: 'Deploy a hard-light wall that stops bullets (not bodies) for 9 s.', cooldown: 18 },
    look: { suit: 0x22242a, armor: 0x6a5a3e, accent: 0xc98a2a, skin: 0x5a4030, trim: 0x15161a },
    design: 'halden', speedMul: 0.96, hp: 100, unlocked: true,
  },
  vesna: {
    id: 'vesna', name: 'VESNA', role: 'Infiltrator', weapon: 'lancer', color: '#c48bff',
    bio: 'Phase-tech prototype who walked out of the lab with the prototype still inside her.',
    ability: { id: 'phase', name: 'PHASE STEP', desc: 'Blink up to 9 m in the direction you look.', cooldown: 8 },
    look: { suit: 0x17141f, armor: 0x2c2440, accent: 0x5b2a8a, skin: 0x9a7560, trim: 0x0f0d14 },
    design: 'vesna', speedMul: 1.02, hp: 100, unlocked: true,
  },
  orrin: {
    id: 'orrin', name: 'ORRIN', role: 'Recon', weapon: 'arbiter', color: '#5dff9e',
    bio: 'Signal hacker who hears the city like sonar. Walls are only a suggestion.',
    ability: { id: 'pulse', name: 'ECHO PULSE', desc: 'Reveal every enemy within 36 m through walls for 4 s.', cooldown: 16 },
    look: { suit: 0x1a2220, armor: 0x34483e, accent: 0x2f8a5a, skin: 0x6e5040, trim: 0x101412 },
    design: 'orrin', speedMul: 1.0, hp: 100, unlocked: true,
  },
  wren: {
    id: 'wren', name: 'WREN', role: 'Medic', weapon: 'corsair', color: '#ff7ad1',
    bio: 'Back-alley trauma surgeon. Patches up anyone who pays — or anyone on her team.',
    ability: { id: 'mend', name: 'MEND FIELD', desc: 'Throw a field that heals allies 22 HP/s for 5 s.', cooldown: 18 },
    look: { suit: 0x221a22, armor: 0xdad6de, accent: 0xd43c8c, skin: 0xb08068, trim: 0x18141a },
    design: 'wren', speedMul: 1.0, hp: 100, unlocked: true,
  },
  torq: {
    id: 'torq', name: 'TORQ', role: 'Demolition', weapon: 'hammer', color: '#ff6a3d',
    bio: 'Decommissioned grid engineer. Solves every problem with overcharged capacitors.',
    ability: { id: 'arc', name: 'ARC CHARGE', desc: 'Lob a charge that explodes after 1.2 s for up to 85 damage.', cooldown: 14 },
    look: { suit: 0x24201c, armor: 0x5a3a2a, accent: 0xff6a3d, skin: 0x4a3428, trim: 0x141210 },
    design: 'torq', speedMul: 0.95, hp: 100, unlocked: true,
  },
};

export const AGENT_ORDER = ['kestrel', 'halden', 'vesna', 'orrin', 'wren', 'torq'];
export const BOT_NAMES = ['Nyx-07', 'Rook', 'Static', 'Pallas', 'Wilder', 'Vigil', 'Cipher', 'Moth', 'Kade', 'Sora', 'Nimbus', 'Drift', 'Ferro', 'Lark', 'Tamsin', 'Oslo', 'Brick', 'Vanta', 'Quill', 'Ember'];
