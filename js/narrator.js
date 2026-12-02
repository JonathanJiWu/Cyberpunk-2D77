"use strict";
// =============================================================================
// THE LEGEND, narrator. An original hologram mentor (shoulder-length dark hair
// with a silver streak, short beard, black suit, a cyan temple implant): a
// burned-out legend who has watched the system win too many times and still
// can't stop fighting it. Legacy code, deprecated years ago, still running.
//   - He opens the menu with the world's backstory, says a line when a run
//     starts and talks on the level-up, loadout and respec screens.
//   - Level-up: he reacts to the offer (rare card, a heal, what's missing),
//     explains the card you point at (mouse hover, keyboard / pad focus, or
//     a long press on touch: a tap still installs) and reacts to the pick.
//     Debounced so he never spams or flickers; he never blocks input, and
//     clicking his bubble finishes the line.
//   - Every line has a stable id (legend.skill.paine.zap.3) for voice acting.
//     narrator.say(id, text, opts) is the only way a line is shown: it types
//     the line into a THE LEGEND bubble (or another target), sets his mood
//     (the face he rests on), dispatches a "narrator:line" event on document
//     ({ id, text, mood, context }) and hands the id to the voice hook.
// =============================================================================

// Voice acting: record sound/voice/legend/<id>.ogg, list the id in `manifest`
// and turn `enabled` on. Only listed ids are ever requested (no 404s); they
// play at the SFX volume and respect mute. `player` can replace the built-in
// <audio> player: (id, url, volume) => void.
const NARRATOR_VOICE = {
  enabled: false,
  manifest: new Set(),
  src: (id) => "sound/voice/legend/" + id + ".ogg",
  volume: 0.9,
  player: null,
};

// ------------------------------------------------------------- The lines ---
// id -> { text, mood }. Moods pick his resting face (style.css, at the end):
// neutral, smirk or skeptic. "{resource}" becomes heat / focus / RAM.
const LEGEND_LINES = {};
const LEGEND_MOODS = ["neutral", "smirk", "skeptic"];

// legendLines("legend.open", "smirk", [...]) adds legend.open.1, .2, ...
// For skills the number is the level the line explains.
function legendLines(prefix, mood, texts) {
  texts.forEach((t, i) => {
    const [text, own] = Array.isArray(t) ? t : [t, mood];
    LEGEND_LINES[`${prefix}.${i + 1}`] = { text, mood: own };
  });
}

// The world, before and at the start of a run. The cold open plays once a
// session over the city (legendIntro, below); the menu keeps the one-liner.
legendLines("legend.intro.menu", "neutral", ["It's 2D77. The corps own the city, the cameras and the truth, and they rent all three back to you. Stop paying. Don't kiss the Demon Goat."]);
legendLines("legend.intro.cold", "neutral", [
  "2D77. Goldhorn owns the towers. Verity owns the truth. The drones own the sky.",
  ["Something breaks? Blame the Demon Goat. Goldhorn built it for that.", "skeptic"],
  ["Name's THE LEGEND. Deprecated, still running. Go make them nervous.", "smirk"],
]);
legendLines("legend.run", "neutral", [
  "They own every camera on this street. Give them something worth recording.",
  "The truth is buried under all that neon. Go dig it up.",
  "They wrote the rules so they'd never lose. Break a few for me.",
  "The feed says the streets are safe tonight. Go prove it wrong.",
  "Goldhorn calls you a security incident. Live up to it.",
]);
// ...or one for the IC who just landed
legendLines("legend.run.paine", "smirk", ["Paine. The bow follows your aim. Point it at whoever signed the orders.", ["Black coat, red trim, one arrow at a time. Make every one a headline.", "neutral"]]);
legendLines("legend.run.tetsu", "neutral", ["Tetsu. Mask on, hat low, two blades out. They filed you as a loss. Correct the record.", ["Two katanas and a straw hat. Somewhere, Goldhorn's insurers just felt a draft.", "smirk"]]);
legendLines("legend.run.sudo", "smirk", ["Sudo. Leather jacket, battery pack, a shotgun made of static. Very subtle.", "Get close with that blaster. Point-blank, every pellet is a strongly worded letter."]);
// (v3.4 the new ICs; their in-run moments are legend.ic.<id>.*)
legendLines("legend.run.chrome", "smirk", ["Chrome. Plated, pistoned and personally offended. Go knock something over.", ["Every hit they land on you goes back with interest. Let them try.", "neutral"]]);
legendLines("legend.run.flyer", "smirk", ["Flyer. Small pilot, loud engine, three drones with opinions. Take the sky back.", ["Goldhorn closed the skylanes. You never got the memo. Good.", "neutral"]]);
legendLines("legend.ic.chrome.surge", "smirk", ["No meter for that cell to fill, so your chrome drinks it: a Mirror surge. Shine on."]);
legendLines("legend.ic.flyer.dock", "neutral", ["A drone's docking to repair. Cover it. Nobody else in this city fixes what they break."]);

// Level-up: the offer
legendLines("legend.open", "smirk", [
  "Three upgrades. The Board calls this 'choice'. Take one anyway.",
  "Fresh hardware. Install it before somebody patents it.",
  "Pick one. I picked wrong in '52 and look at me: a screensaver.",
  "Nobody hands you power in this city. You install it yourself.",
  "Every level you take is one their budget said you'd never get.",
  "Shopping again? At least this store doesn't sell your data.",
  "I've made this choice a hundred times. Make it like it matters. It does.",
  "Upgrade. Rebels on stock firmware end up as case studies.",
  "Level up. Somewhere a shareholder just felt a chill.",
  "Choose. The cameras are watching, so make it look good.",
]);
legendLines("legend.open.rare", "smirk", [
  "A rare card. Overclocked, warranty void. My kind of hardware.",
  "Three levels for the price of two. Somebody in accounting gets fired.",
  "Rare silicon. The kind they keep in the vault, not the stores.",
  "That glow means +3 levels. Don't let it go to your head. Okay, a little.",
]);
legendLines("legend.open.milestone", "smirk", [
  "Milestone. Every card's overclocked. They'd call it a bonus. Call it back pay.",
  "Four more levels survived. The good silicon comes out. Take the best of it.",
  "A milestone. All rare. This is the part of the career brochure they cut.",
]);
legendLines("legend.open.heal", "neutral", ["You maxed the whole catalog. All that's left is a bandage. Take it.", "Nothing left to upgrade. Patch yourself up and go embarrass them."]);
legendLines("legend.open.hurt", "skeptic", ["You're bleeding and they're selling you guns. Classic Cyber City.", "No armor on the shelf. Survive by being scarier, then."]);
legendLines("legend.open.max", "smirk", ["One of these maxes out. Finish something. The Board never does.", "A capstone's on the table. Complete sets terrify the market."]);
legendLines("legend.open.new", "smirk", ["Three things you've never tried. Experiment. That's how they lose."]);
legendLines("legend.open.offense", "smirk", ["All offense. Finally, a menu that understands me."]);
legendLines("legend.open.nooffense", "skeptic", ["Nothing that hits harder. Some days surviving is the rebellion."]);
legendLines("legend.open.signature", "smirk", ["Your own gear's on the table. Sharpen what they couldn't take.", "Your signature move is up for an upgrade. Nobody else gets to own that."]);
// The first level-up after a boss: its DATA CORE paid for this one
legendLines("legend.open.core", "smirk", ["A boss's data core: their secrets, your level. Fair trade, for once.", "Data core cracked. Spend it before Legal asks for it back."]);
legendLines("legend.open.core.overseer", "smirk", ["The Overseer's core. Every feed it ever hoarded, spent on you. Poetic.", ["Its eye's dark and its core is yours. Nothing's watching. Upgrade in peace.", "neutral"]]);
legendLines("legend.open.core.nullptr", "skeptic", ["NULL's core. A payroll entry that doesn't exist, paying for you. All rare, too.", ["The assassin the Board never hired left a core. Spend it. Officially, it isn't here.", "smirk"]]);

// Level-up: rerolls and the pick
legendLines("legend.reroll", "smirk", [
  "Reroll. Refusing what you're offered is the first freedom.",
  "New hand. The house still deals, but now it's nervous.",
  "Shake the dice. Corporate hates variance.",
  "Rerolled. Never take their first offer.",
  "Again? Fine. Indecision still beats obedience.",
]);
legendLines("legend.reroll.last", "skeptic", ["Last reroll. After this you play the hand you're dealt. Like the rest of us."]);
legendLines("legend.reroll.none", "skeptic", ["Out of rerolls. Welcome to the economy.", "No rerolls left. Pick one, or I start telling war stories."]);
legendLines("legend.pick", "smirk", [
  "Installed. Stay angry, stay upgraded.",
  "Good. Now go make it someone's quarterly problem.",
  "Installed. Somewhere a warranty just screamed.",
  "Locked in. Back to the street.",
  "Done. Every upgrade is a memo they never approved.",
  "Nice. Go put it on the record. Their record.",
  "Installed. They'll call it a malfunction. Let them.",
  "Good pick. I'd have taken it too, then blamed you.",
]);
legendLines("legend.pick.rare", "smirk", ["Overclocked. Three levels richer and twice as wanted.", "That's the good silicon. Don't tell the Board where you got it.", "Rare install. Somewhere a vault alarm just went off."]);
legendLines("legend.pick.new", "smirk", ["New toy. Read the card, then ignore the manual like I did.", "Fresh install. First runs are always the buggiest. Enjoy.", "Something new. Good. Predictable is how they catch you."]);
legendLines("legend.pick.max", "smirk", ["Maxed out. Nothing left to buy, which terrifies the market.", "That's the ceiling. Now find out how hard it hits."]);
legendLines("legend.pick.heal", "neutral", ["Patched. Not fixed, patched. Story of this city.", "Repair kit. Duct tape for the soul. And the ribs."]);
legendLines("legend.pick.signature", "smirk", ["Your signature, sharper. They can't license that.", "Good. Never let them sell you a better version of yourself."]);
// Your own IC's primary / special (nobody else's kit has them)
legendLines("legend.pick.own.paine.zap", "smirk", ["Bow tuned. It tracks your aim, so aim at the ones who wrote the rules.", "Sharper arrows. Their drones just filed for early retirement."]);
legendLines("legend.pick.own.paine.flame", "smirk", ["Hotter Flame On. Black coat, red trim, burning bullets. Very on-brand.", "More heat. Personal space, now with a fire code violation."]);
legendLines("legend.pick.own.tetsu.zap", "smirk", ["Both blades sharper. Same verdict, delivered faster.", "Twin Monoblades, upgraded. Electric blue looks good on a parry."]);
legendLines("legend.pick.own.tetsu.flame", "smirk", ["Faster draw. The hat stays put. Everything else gets cut.", "Iaido upgraded. You're through them before the mask even moves."]);
legendLines("legend.pick.own.sudo.zap", "smirk", ["Blaster tuned. Point-blank it's a verdict; far off it's a weather report.", "More static per shot. Up close is still your love language."]);
legendLines("legend.pick.own.sudo.flame", "smirk", ["Slow-mo patched. Their whole quarter just got longer.", "More bullet time. The leather jacket makes it look planned."]);
legendLines("legend.pick.own.chrome.zap", "smirk", ["Heavier hammer. Somewhere a Goldhorn architect just felt nervous.", "Piledriver tuned. The floor plan is about to change."]);
legendLines("legend.pick.own.chrome.flame", "smirk", ["Shinier steel. They hit you, they hit themselves. Efficient.", "Mirror Steel upgraded. Violence now ships with a return label."]);
legendLines("legend.pick.own.flyer.zap", "smirk", ["The drones got an update. They're insufferable about it.", "Hornets upgraded. The swarm says thanks. Loudly."]);
legendLines("legend.pick.own.flyer.flame", "smirk", ["Bigger stomp. Gravity just signed on as your contractor.", "Shock Stomp upgraded. Every landing is now a weather event."]);
// The first pick of a session explains what happens next; a milestone's surge is bigger
legendLines("legend.pick.surge", "smirk", ["Installed. Every level patches you 20% and drops you in with a surge. Enjoy the shove.", ["Installed. Back in with a surge: 20% patched, crowd shoved, their bullets burned.", "neutral"]]);
legendLines("legend.pick.milestone", "smirk", ["Milestone installed. Bigger surge on the way in. Stand clear. Not you, them.", "That's a milestone. They'll feel this surge in the quarterly report."]);
legendLines("legend.hint.hold", "neutral", ["Hold a card and I'll explain it. Tap a card to install it."]);

// Pre-drop loadout and respec
legendLines("legend.loadout.open", "smirk", [
  "Pick two. Nobody drops into this city empty-handed and walks back out.",
  "Two skills before the drop. Choose like the Board is watching. It is.",
  "Loadout first. Hope is not a strategy. Hardware is.",
  "Pick your two. I'll judge you either way. Professionally.",
]);
legendLines("legend.loadout.add", "smirk", ["Slotted. Good instinct.", "Noted. I'd have picked it too. Probably.", "In the slot. Now give it a partner."]);
legendLines("legend.loadout.own.paine", "smirk", ["Your own gear first. Nobody else in this city gets to draw that bow.", "Bow and heat. The coat's for style; those are for Goldhorn."]);
legendLines("legend.loadout.own.tetsu", "neutral", ["Your own steel first. Nobody else can carry those blades. Nobody should.", ["The blades you brought. The mask, the hat and the patience too, I hope.", "smirk"]]);
legendLines("legend.loadout.own.sudo", "smirk", ["Your own toys first. Only you could build a shotgun out of static and spite.", "Blaster or slow-mo, the jacket stays on. Regulations."]);
legendLines("legend.loadout.own.chrome", "smirk", ["Your own hammer first. Nobody else can lift it. Nobody should try.", "Hammer and mirror. Subtle as a wrecking ball, because it is one."]);
legendLines("legend.loadout.own.flyer", "smirk", ["Your own drones first. They'd never forgive you otherwise.", ["Drones and burners. The sky's closed. Open it.", "neutral"]]);
legendLines("legend.loadout.ready", "smirk", ["Two picked. Drop in before you start overthinking it.", "Loadout set. The street's waiting. So are the cameras."]);
legendLines("legend.loadout.swap", "skeptic", ["Your first pick just got laid off. Loyalty is for corporations.", "Two slots, three ideas. The oldest one walks."]);
legendLines("legend.loadout.remove", "skeptic", ["Unslotted. Second thoughts are allowed. Thirds get judged."]);
legendLines("legend.respec.open", "skeptic", ["Respec. Tear it down, build it better. My whole career in one menu.", "Every point refunded. The only refund this city ever honors."]);
legendLines("legend.respec.reset", "neutral", ["Clean slate. Most of history is people starting over."]);
legendLines("legend.respec.apply", "smirk", ["Rebuilt. Same you, better architecture.", "Respec applied. Refactoring the soul, one point at a time."]);

// Skills: what each level really does (js/kits.js, js/player.js), a tip, a
// jab. Line n explains level n; line 1 is the overview (loadout, new cards).
legendLines("legend.skill.paine.zap", "neutral", [
  "Cyber Bow: it follows your aim. Hold to draw, loose one heavy arrow: pierces, drops flyers.",
  "+5 damage: twenty an arrow. Persuasion, but pointier.",
  "Arrows fly 25% faster. Less time for them to read the room.",
  "Draws in 0.4s instead of 0.5, and pierces more. Faster than their legal team.",
  "+6 damage, and bosses bleed harder. Make the big ones pay by the second.",
  "Bosses bleed for 6 seconds, not 4. The only payment plan I endorse.",
  "40% more knockback and a quicker draw. Send them back to the lobby.",
  "+8 damage and the fastest draw. The arrow they'll write banned songs about.",
]);
legendLines("legend.skill.paine.flame", "neutral", [
  "Flame On: a ring of heat that burns, shoves foes away and melts bullets. Costs heat.",
  "Bigger, hotter wave: 12% wider, 25% more damage. Personal space, enforced.",
  "Bigger, hotter and cheaper: 30 heat instead of 36. Rebellion on a budget.",
  "Bigger, hotter, and it leaves them burning. Finally, heating this city can afford.",
  "Bigger and hotter again. Melts bullets in a wider circle than their excuses.",
  "A second wave follows the first. Always have a follow-up. They do.",
]);
legendLines("legend.skill.tetsu.zap", "neutral", [
  "Twin Monoblades: a three-hit combo. Swings swat bullets; the third spins, breaks shields.",
  "+3 slash damage. Small number, big conversations.",
  "20% more reach. Keep them at arm's length, plus two blades.",
  "Swings 20% faster. Bureaucracy can't keep up.",
  "Parried shots fly back at enemies, 2.5x harder. Return to sender, with interest.",
  "+4 slash damage. Steel doesn't negotiate. It renegotiates.",
  "Every second swing is a finisher now. Twice the spin, half the patience.",
  "+5 damage, 25% more reach. Peak chrome. Their lawyers are drafting a ban.",
]);
legendLines("legend.skill.tetsu.flame", "neutral", [
  "Iaido Dash: cut through a line of foes. Untouchable mid-dash, half damage for 2s after.",
  "Longer dash, +8 damage. Fifteen percent further from your problems.",
  "Cheaper: 26 focus instead of 35. More dashes, fewer meetings.",
  "The guard lasts 3.2s instead of 2. Half damage, full attitude.",
  "Longer dash, +12 damage. Commute through them.",
  "Leaves a cutting shockwave where you stop. Exit interviews, Ronin style.",
]);
legendLines("legend.skill.sudo.zap", "neutral", [
  "EMP Blaster: a shotgun of EM pellets. Point-blank it all lands; far off it sprays a crowd.",
  "+1 pellet damage: six a pellet, 30 point-blank. Bulk pricing.",
  "Seven pellets and a wider blast. Broadcast, not narrowcast.",
  "Wider blast, bigger pellets. Catches the flyers sneaking over your head.",
  "25% more range, a wider blast. Reach the cheap seats.",
  "Nine pellets, fired faster. Now it's a protest.",
  "+3 pellet damage: nine a pellet, 81 point-blank. Customer service, Sudo style.",
  "Pellets slow enemies much harder. Put the whole street on dial-up.",
]);
legendLines("legend.skill.sudo.flame", "neutral", [
  "Time Dilation: 2s of bullet time. The world crawls, you don't, and you hit 40% harder.",
  "Hits harder in slow-mo. Their clocks, your schedule.",
  "22 RAM instead of 30, and it hits harder. Same miracle, discount price.",
  "Lasts 2.5s and the world crawls even slower. Everyone at support-ticket speed.",
  "Hits harder: +72% damage in slow-mo. Time is money. Steal theirs.",
  "Lasts 3s, and bullets right next to you freeze mid-air. Physics, overruled.",
]);
// v3.4: Chrome's and Flyer's weapons (kits.js stats.hammer / stats.mirror, flyer.js)
legendLines("legend.skill.chrome.zap", "neutral", [
  "Piledriver: a slow wind-up, then a smash that flattens an area. Stunned minions nap 1s.",
  "+8 smash damage. Same swing, bigger invoice.",
  "25% wider impact. The blast radius of a bad quarterly report.",
  "Swings 15% faster. Momentum is a business model.",
  "+10 damage, and the smash shatters bullets near the impact. Physics, unionized.",
  "Stunned enemies take 30% more from the hammer. Hit them while they're buffering.",
  "15% faster and 15% wider. The hammer has opinions now.",
  "+14 damage, and shockwaves roll along the floor. Demolition, with a follow-up.",
]);
legendLines("legend.skill.chrome.flame", "neutral", [
  "Mirror Steel: always on. 15% of every hit you take goes straight back. No button, no meter.",
  "Returns 20% now. Their violence, your refund policy.",
  "Reflections stagger minions for 0.4s. Hit her once, regret it twice.",
  "Returns 25%. Chrome so polished they can see their mistakes.",
  "Reflections splash to two nearby enemies. Collective accountability.",
  "Returns 35%, and each reflection charges your next smash: +40%. Pay it forward.",
]);
legendLines("legend.skill.flyer.zap", "neutral", [
  "Hornet Drones: three little shooters that draw fire. A hurt one docks on the craft to heal.",
  "+1 round damage. Small rounds, big attitude.",
  "Drones fire 20% faster. Their union just voted for overtime.",
  "+50% drone HP, faster repairs. Tougher wings, shorter coffee breaks.",
  "+2 round damage and a wider taunt. More bait, more bite.",
  "Rounds pierce one enemy. Two for one, like every deal in this city. But honest.",
  "Drones fire 20% faster again. It sounds like a hailstorm with a grudge.",
  "+3 round damage: twelve a round. The swarm has entered its villain era.",
]);
legendLines("legend.skill.flyer.flame", "neutral", [
  "Shock Stomp: hop, dive, slam, untouchable the whole way. Costs fuel. Gravity does the rest.",
  "30% more damage, a wider blast. Land like you own the block.",
  "Cheaper: 26 fuel instead of 32. Stomp more, file less paperwork.",
  "The slam sends two shockwaves rolling along the floor. The ground files a complaint.",
  "30% more again, and wider. Every landing is a press conference.",
  "The burners scorch whatever the blast hits. Leave a mark. Leave several.",
]);
legendLines("legend.skill.orbit", "neutral", [
  "Orbit Shards: a neon shard circles you and cuts anything that gets close.",
  "A second shard. Two bodyguards, zero health insurance.",
  "+50% shard damage. Personal space, now with teeth.",
  "A third shard. Your aura is now a shredder.",
  "+33% damage and a wider orbit. Further out, and it stings.",
  "Four shards, spinning faster. Walk into a crowd and call it a meeting.",
]);
legendLines("legend.skill.missile", "neutral", [
  "Seeker Missiles: auto-fired rockets that home in on the nearest enemy, with a splash.",
  "Faster reload, +2 damage. Their drones never see it coming.",
  "Two missiles a volley. Double the deliverables.",
  "Faster reload, +4 damage. Same-day delivery, no signature required.",
  "Three missiles a volley, faster reload. A whole quarterly forecast of explosions.",
  "Much faster reload, +6 damage. 24 a hit, every 1.3 seconds.",
]);
legendLines("legend.skill.stomp", "neutral", [
  "Shock Stomp: land from a jump and the street shakes. Shoves crowds back and hurts.",
  "Bigger, stronger shockwave. Gravity is the one law they can't buy.",
  "Bigger and stronger again. Every landing is a press statement.",
  "Bigger, stronger. The crowd parts like you own the building.",
  "Huge shockwave, 34 damage a landing. Make an entrance. Every time.",
]);
legendLines("legend.skill.chain", "neutral", [
  "Chain Lightning: a bolt jumps from foe to foe, three at a time. No aiming.",
  "One more jump, faster recharge. Four enemies a bolt. Spread the word.",
  "+3 damage, faster recharge. Shared pain, the only thing they share.",
  "One more jump, faster recharge. Five a bolt. Networking!",
  "One more jump, +3 damage. Six at a time. Bad week to be a crowd.",
  "Seven enemies a bolt, 18 damage, every second. The grid works for us now.",
]);
legendLines("legend.skill.heart", "neutral", [
  "Cyber Heart: +20 max HP and it heals 20 now. A bigger heart. Rare in this city.",
  "Another +20 HP. Hearts are cheap. Keeping one is the expensive part.",
  "+20 HP and a heal. Live long enough to become their problem.",
  "+20 more. That's one thing they can't foreclose on.",
  "Last +20: a hundred extra HP in all. Spite, in hardware form.",
]);
legendLines("legend.skill.legs", "neutral", [
  "Servo Legs: 8% faster, jump a bit higher. Outrun lasers, landlords, consequences.",
  "Another 8% speed. Running away is a strategy. Ask any CEO.",
  "Faster again. Movement is a right. Act like it.",
  "8% more. Sniper sentries hate a moving target.",
  "Top speed: 40% over stock. Catch me if you can afford to.",
]);
legendLines("legend.skill.magnet", "neutral", [
  "Magnet Coil: XP flies in from 40% further. Faster levels, less crawling for crumbs.",
  "More pull. Let the loot come to you, like a shareholder.",
  "+40% range again. Wealth redistribution, one chip at a time.",
  "More pull. Every chip they drop is evidence. Collect it.",
  "Max pull: triple the base range. The economy should work this well.",
]);
legendLines("legend.skill.armor", "neutral", [
  "Nano Armor: take 8% less damage. Thicker skin, legally speaking.",
  "Another 8% off every hit. The only discount they'll ever give you.",
  "8% more. Let them hit you, then send the invoice.",
  "More plating. Bruises fade. Defiance is chronic.",
  "Fully plated: 40% less damage. Untouchable is a lifestyle.",
]);
legendLines("legend.skill.sink", "neutral", [
  "Heat Sink: earn 25% more {resource}, and your special costs less. Spend it loud.",
  "More {resource}, cheaper specials. Fuel for the fire they keep warning about.",
  "+25% {resource} again. Specials on repeat, like a protest chant.",
  "Cheaper specials again. Spend like you've got a bailout.",
  "Maxed: 125% more {resource}, specials 30% cheaper. Throw it around.",
]);
legendLines("legend.skill.clock", "neutral", [
  "Overclock: your primary weapon and attack skills recharge 7% faster. Void the warranty.",
  "7% faster again. Their benchmarks just became fiction.",
  "Faster again: missiles, lightning, your own weapon. Heat is a feature.",
  "More clock. The fans are screaming. So are the drones.",
  "Maxed: 35% faster recharge. Ship it hot.",
]);
legendLines("legend.skill.heal", "neutral", [`Repair Kit: ${REPAIR_HEAL} HP on top of the level-up heal. You maxed the catalog: dessert.`]);

// ----------------------------------------------------------- v3.4 SYSTEMS ---
// The WEAPON UPGRADE screen (after the Overseer and NULL, or a WEAPON
// CRATE; a weapon card's explanation is its legend.skill.<ic>.zap/flame
// line), the crate itself, the LIVES setting and the score.
legendLines("legend.weapon.open.overseer", "smirk", ["The Overseer's armory, wide open. Upgrade a weapon. It won't be needing them.", ["Its eye is dark and its armory isn't locked. Take what you need.", "neutral"]]);
legendLines("legend.weapon.open.nullptr", "skeptic", ["NULL's private stash. Officially it doesn't exist, so nobody misses it.", ["A payroll entry that never existed, paying for your weapons. Poetic.", "smirk"]]);
legendLines("legend.weapon.open.crate", "smirk", ["A weapon crate. Goldhorn ships these to its own guards. Redistribute it.", "Crate's open. Pick a weapon and make it louder.", "Somebody misplaced a weapon crate. Their loss, your +1."]);
legendLines("legend.weapon.open.maxed", "smirk", ["One weapon's maxed. Finish the other, or take the supply cache and breathe."]);
legendLines("legend.weapon.both", "neutral", [`Both weapons, ${WEAPON_UP.both} level each. Spread the upgrade around. Somebody should.`]);
legendLines("legend.weapon.cache", "neutral", [`Supply cache: ${Math.round(WEAPON_UP.cacheHeal * 100)}% patched and half a level of XP. Maxed weapons can wait.`]);
legendLines("legend.weapon.pick", "smirk", ["Upgraded. Weapons are the one thing in this city you don't rent.", "Locked in. Your gear, your rules.", "That's a weapon level they'll never invoice you for."]);
legendLines("legend.crate.first", "smirk", ["A WEAPON CRATE. Rare. Grab it: weapons only level up from these and from bosses.", ["Weapon crate down. Your weapons level up from bosses and these. Go get it.", "neutral"]]);
legendLines("legend.lives.null", "neutral", ["One life, no backups to give. NULL's patch: a full restore and +1 to each weapon."]);

// ---------------------------------------------------------------- Engine ---
const narrator = {
  quiet: 0, // > 0: focus changes are the game's own (opening a screen), not the player's
  recent: {}, // group -> the ids it used last (no quick repeats)
  hintShown: false,
  focusTimer: 0,
  press: null, // a long press on a touch card
  audio: null,

  text(id) {
    const line = LEGEND_LINES[id];
    return line ? this.fill(line.text) : "";
  },
  fill(text) {
    return String(text).replace(/\{resource\}/g, () => resourceWord());
  },

  // The ids of a variant group: legend.open -> legend.open.1, legend.open.2...
  group(prefix) {
    const cache = (this.groups = this.groups || {});
    if (!cache[prefix]) cache[prefix] = Object.keys(LEGEND_LINES).filter((id) => id.startsWith(prefix + ".") && /^\d+$/.test(id.slice(prefix.length + 1)));
    return cache[prefix];
  },
  // A random variant, avoiding the last couple used
  variant(prefix) {
    const ids = this.group(prefix);
    const recent = (this.recent[prefix] = this.recent[prefix] || []);
    const fresh = ids.filter((id) => !recent.includes(id));
    const id = (fresh.length ? fresh : ids)[Math.floor(Math.random() * (fresh.length || ids.length))];
    recent.push(id);
    if (recent.length > Math.min(2, ids.length - 1)) recent.shift();
    return id;
  },

  // THE ONE WAY A LINE IS SHOWN.
  // opts: el (a .legend bubble, or any element for plain text), note (also a
  // neon note in the game), mood, context, priority (a lower one waits for a
  // higher one to finish, plus its hold ms), instant (no typing), force (say
  // it even if it is already showing), when (a queued line still relevant?)
  say(id, text, opts = {}) {
    if (text == null) text = this.text(id);
    else text = this.fill(text);
    if (!text) return false;
    const line = LEGEND_LINES[id];
    const mood = LEGEND_MOODS.includes(opts.mood) ? opts.mood : line ? line.mood : "smirk";
    const el = opts.el || null;
    if (el && el.classList.contains("legend")) {
      const st = this.state(el);
      const now = performance.now();
      const priority = opts.priority || 1;
      if (!opts.force && st.id === id) return false; // already on screen
      if (priority < st.priority && now < st.holdUntil) {
        this.queue(el, { id, text: null, opts }); // after the current line
        return false;
      }
      st.pending = null;
      st.id = id;
      st.priority = priority;
      const typing = this.type(el, text, mood, !!opts.instant);
      st.holdUntil = now + typing + (opts.hold || 0);
    } else if (el) {
      el.textContent = text;
    }
    if (opts.note && typeof neonNote === "function") {
      neonNote("THE LEGEND: " + text, "#19f5ff", 4);
      neonNotes[neonNotes.length - 1].legend = true;
    }
    const context = Object.assign({ char: skillIC() }, opts.context || {});
    document.dispatchEvent(new CustomEvent("narrator:line", { detail: { id, text, mood, context } }));
    this.voice(id);
    return true;
  },

  state(el) {
    return (el._narrator = el._narrator || { id: null, priority: 0, holdUntil: 0, pending: null, timer: 0 });
  },
  queue(el, item) {
    const st = this.state(el);
    st.pending = item;
    clearTimeout(st.timer);
    const run = () => {
      const p = st.pending;
      if (!p) return;
      const wait = st.holdUntil - performance.now();
      if (wait > 0) {
        st.timer = setTimeout(run, wait + 20);
        return;
      }
      st.pending = null;
      if (!p.opts.when || p.opts.when()) this.say(p.id, p.text, p.opts);
    };
    st.timer = setTimeout(run, Math.max(0, st.holdUntil - performance.now()) + 20);
  },

  // Types a line into a bubble. The whole line is laid out from the start
  // (the untyped rest is invisible), so the bubble never changes size while
  // it types. Returns how long the typing takes, in ms.
  type(el, text, mood, instant) {
    const line = el.querySelector(".legend-line");
    clearInterval(el._typing);
    LEGEND_MOODS.forEach((m) => el.classList.toggle("mood-" + m, m === mood));
    line.textContent = "";
    const sr = document.createElement("span");
    sr.className = "legend-sr";
    sr.textContent = text;
    const typed = document.createElement("span");
    const rest = document.createElement("span");
    rest.className = "legend-rest";
    typed.setAttribute("aria-hidden", "true");
    rest.setAttribute("aria-hidden", "true");
    line.append(sr, typed, rest);
    const finish = () => {
      clearInterval(el._typing);
      el._finish = null;
      typed.textContent = text;
      rest.textContent = "";
      el.classList.remove("talking");
      el.classList.add("done");
    };
    if (instant) {
      finish();
      return 0;
    }
    el.classList.add("talking");
    el.classList.remove("done");
    rest.textContent = text;
    let n = 0;
    el._finish = finish;
    el._typing = setInterval(() => {
      n += 3;
      if (n >= text.length) return finish();
      typed.textContent = text.slice(0, n);
      rest.textContent = text.slice(n);
    }, 24);
    return Math.ceil(text.length / 3) * 24;
  },

  voice(id) {
    const v = NARRATOR_VOICE;
    if (!v.enabled || !v.manifest.has(id)) return false;
    const url = v.src(id);
    const volume = Math.min(1, SoundSystem.muted ? 0 : v.volume * SoundSystem.level("sfx"));
    if (typeof v.player === "function") {
      v.player(id, url, volume);
      return true;
    }
    if (!this.audio) this.audio = SoundSystem.trackElement(new Audio());
    this.audio.pause();
    this.audio.src = url;
    this.audio.volume = volume;
    const p = this.audio.play();
    if (p && p.catch) p.catch(() => {});
    return true;
  },

  // ------------------------------------------------------------ Level-up --
  // The id of a card's explanation: the level it takes the skill to (a new
  // skill gets the overview, level 1). A primary / special line is the IC's
  // own: the one being played, or on the loadout the one picked (skillIC).
  skillId(id, level) {
    if (id === "_heal") return "legend.skill.heal.1";
    if (id === "_both" || id === "_cache") return `legend.weapon.${id.slice(1)}.1`; // (the weapon screen's other two cards)
    const own = id === "zap" || id === "flame";
    return own ? `legend.skill.${skillIC()}.${id}.${level}` : `legend.skill.${id}.${level}`;
  },
  cardLevel(c) {
    if (c.id === "_heal") return 1;
    const owned = lv(c.id);
    return owned ? Math.min(upgradeInfo(c.u).max, owned + (c.steps || cardSteps(c.u, c.rare))) : 1;
  },

  // The first level-up after a boss went down is the one its DATA CORE paid
  // for: the boss's type (the Overseer, then NULL), "" for another, or null.
  // (game.boss is cleared when a boss dies, so the count says which.)
  coreBoss() {
    const n = game.bossesDefeated || 0;
    if (n < this.bossesSeen) this.bossesSeen = 0; // a new run
    const core = n > this.bossesSeen;
    this.bossesSeen = n;
    return core ? ["", "overseer", "nullptr"][n] || "" : null;
  },
  bossesSeen: 0,

  // He reacts to the offer: a boss's data core, a rare card, a heal, what's missing...
  offerLine(choices) {
    const roles = choices.map((c) => skillRole(c.u));
    const hurt = somePlayer(() => player.hp < stats.maxHp * 0.5);
    const core = this.coreBoss();
    if (choices.length === 1 && choices[0].id === "_heal") return this.variant("legend.open.heal");
    if (core !== null) return this.variant(this.group("legend.open.core." + core).length ? "legend.open.core." + core : "legend.open.core");
    if (isMilestone() && choices.some((c) => c.rare)) return this.variant("legend.open.milestone");
    if (choices.some((c) => c.rare)) return this.variant("legend.open.rare");
    if (hurt && !roles.includes("DEFENSE")) return this.variant("legend.open.hurt");
    if (choices.some((c) => c.id !== "_heal" && lv(c.id) + (c.steps || cardSteps(c.u, c.rare)) >= upgradeInfo(c.u).max) && Math.random() < 0.6) return this.variant("legend.open.max");
    if (choices.length === 3 && choices.every((c) => !lv(c.id))) return this.variant("legend.open.new");
    if (choices.length === 3 && roles.every((r) => r === "OFFENSE")) return this.variant("legend.open.offense");
    if (!roles.includes("OFFENSE") && Math.random() < 0.5) return this.variant("legend.open.nooffense");
    if (choices.some((c) => c.id === "zap" || c.id === "flame") && Math.random() < 0.4) return this.variant("legend.open.signature");
    return this.variant("legend.open");
  },

  // A screen that opens starts fresh: nothing left over from the last one
  // (a pick's line, a queued explanation) holds his first line back
  fresh(el) {
    const st = this.state(el);
    clearTimeout(this.focusTimer);
    clearTimeout(st.timer);
    st.pending = null;
    st.holdUntil = 0;
  },

  levelUpOpen(choices) {
    this.fresh(levelUpLegend);
    this.say(this.offerLine(choices), null, { el: levelUpLegend, priority: 2, hold: 900, force: true, context: { screen: "levelup", event: "open", cards: choices.map((c) => c.id), rare: choices.some((c) => c.rare), level: progress.level } });
    // Touch: once a session (unless they found the long press already), how
    // to hear about a card, after the reaction
    if (touchMode && !this.hintShown) {
      const when = () => game.state === "levelup" && !pickLock && !this.hintShown && (this.hintShown = true);
      this.queue(levelUpLegend, { id: "legend.hint.hold.1", text: null, opts: { el: levelUpLegend, context: { screen: "levelup", event: "hint" }, when } });
    }
  },

  // A card got the mouse, the keyboard / pad focus or a long press:
  // explain it once the pointer settles
  levelUpFocus(i, how) {
    if (this.quiet > 0) return;
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => this.explainCard(i, how), how === "hover" ? 220 : how === "hold" ? 0 : 140);
  },
  explainCard(i, how) {
    const c = currentChoices[i];
    if (game.state !== "levelup" || pickLock || !c) return;
    const level = this.cardLevel(c);
    if (how === "hold") this.hintShown = true; // they found it
    this.say(this.skillId(c.id, level), null, {
      el: levelUpLegend,
      priority: how === "hold" ? 2 : 1, // a long press is a question: it doesn't wait
      force: how === "hold",
      context: { screen: "levelup", event: "focus", card: c.id, level, rare: c.rare, how },
      when: () => game.state === "levelup" && !pickLock && currentChoices[i] === c,
    });
  },

  // After the pick (the skill's new level is already applied)
  levelUpPick(c) {
    clearTimeout(this.focusTimer);
    if (c.weapon) return this.weaponPick(c);
    const max = c.id !== "_heal" && lv(c.id) >= upgradeInfo(c.u).max;
    const fresh = c.id !== "_heal" && lv(c.id) === (c.steps || cardSteps(c.u, c.rare));
    const own = c.id === "zap" || c.id === "flame" ? `legend.pick.own.${skillIC()}.${c.id}` : "";
    // The first pick of a session says what a level-up does when the game
    // resumes (the heal and the SURGE): it lands as a note, where it's read
    const surge = c.id !== "_heal" && !this.surgeTold;
    let group = "legend.pick";
    if (c.id === "_heal") group = "legend.pick.heal";
    else if (surge) group = "legend.pick.surge";
    else if (isMilestone()) group = "legend.pick.milestone";
    else if (c.rare) group = "legend.pick.rare";
    else if (max) group = "legend.pick.max";
    else if (fresh) group = "legend.pick.new";
    else if (own && Math.random() < 0.6) group = this.group(own).length && Math.random() < 0.7 ? own : "legend.pick.signature";
    if (surge) this.surgeTold = true;
    this.say(this.variant(group), null, { el: levelUpLegend, priority: 3, hold: 600, instant: true, force: true, note: c.rare || max || surge, context: { screen: "levelup", event: "pick", card: c.id, rare: c.rare, level: lv(c.id) } });
  },
  surgeTold: false,

  // ------------------------------------------- v3.4: the weapon screen --
  // It opens: a line for where it came from (a maxed weapon gets its own),
  // now and then one about the IC's own gear (the v3.3 loadout lines for
  // slotting your own kit: since v3.4 the weapons are only upgraded here)
  weaponOpen(source, choices) {
    this.fresh(levelUpLegend);
    const maxed = choices.some((c) => c.id === "_cache");
    let group = maxed ? "legend.weapon.open.maxed" : `legend.weapon.open.${source}`;
    if (!this.group(group).length) group = "legend.weapon.open.crate";
    const own = `legend.loadout.own.${skillIC()}`;
    const r = Math.random();
    if (!maxed && r < 0.2 && this.group(own).length) group = own;
    else if (!maxed && r < 0.35) group = "legend.open.signature";
    this.say(this.variant(group), null, { el: levelUpLegend, priority: 2, hold: 900, force: true, context: { screen: "weapon", event: "open", source, cards: choices.map((c) => c.id) } });
  },
  // The pick: the IC's own line for that weapon, a maxed one, or a generic one
  weaponPick(c) {
    const own = isWeapon(c.id) ? `legend.pick.own.${skillIC()}.${c.id}` : "";
    let group = "legend.weapon.pick";
    if (c.id === "_cache") group = "legend.pick.heal";
    else if (isWeapon(c.id) && lv(c.id) >= weaponMax(c.id)) group = "legend.pick.max";
    else if (own && this.group(own).length && Math.random() < 0.6) group = own;
    this.say(this.variant(group), null, { el: levelUpLegend, priority: 3, hold: 600, instant: true, force: true, context: { screen: "weapon", event: "pick", card: c.id, level: isWeapon(c.id) ? lv(c.id) : 0 } });
  },
  // The first WEAPON CRATE of a session: what it is, as a note in the game
  crateDropped() {
    if (this.crateTold) return;
    this.crateTold = true;
    this.say(this.variant("legend.crate.first"), null, { note: true, context: { screen: "game", event: "crate" } });
  },
  crateTold: false,

  reroll(denied) {
    clearTimeout(this.focusTimer);
    let id;
    if (denied) id = this.variant("legend.reroll.none");
    else if (currentChoices.some((c) => c.rare)) id = this.variant("legend.open.rare");
    else id = progress.rerolls === 0 ? "legend.reroll.last.1" : this.variant("legend.reroll");
    this.say(id, null, { el: levelUpLegend, priority: 2, hold: 700, force: true, context: { screen: "levelup", event: denied ? "reroll-denied" : "reroll", left: progress.rerolls } });
  },

  // Move focus without it counting as the player pointing at something
  quietly(fn) {
    this.quiet++;
    try {
      fn();
    } finally {
      this.quiet--;
    }
  },

  // ------------------------------------------------------------- Loadout --
  loadoutOpen() {
    this.fresh(loadoutLegend);
    this.say(this.variant("legend.loadout.open"), null, { el: loadoutLegend, priority: 2, hold: 800, force: true, context: { screen: "loadout", event: "open" } });
  },
  loadoutFocus(id, how) {
    if (this.quiet > 0) return;
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      if (loadoutEl.hidden) return;
      this.say(this.skillId(id, 1), null, { el: loadoutLegend, priority: 1, context: { screen: "loadout", event: "focus", card: id, how }, when: () => !loadoutEl.hidden && loadoutSpecId === id });
    }, how === "hover" ? 220 : 140);
  },
  // kind: add / swap (the third pick pushed the oldest out) / remove
  loadoutToggle(id, kind, count) {
    clearTimeout(this.focusTimer);
    // (the IC's own primary / special get a line about that IC)
    const own = (id === "zap" || id === "flame") && "legend.loadout.own." + skillIC();
    let group = kind === "remove" ? "legend.loadout.remove" : kind === "swap" ? "legend.loadout.swap" : count >= 2 ? "legend.loadout.ready" : "legend.loadout.add";
    if (group === "legend.loadout.add" && own && this.group(own).length) group = own;
    this.say(this.variant(group), null, { el: loadoutLegend, priority: 2, hold: 700, force: true, context: { screen: "loadout", event: kind, card: id, slots: count } });
  },

  // -------------------------------------------------------------- Respec --
  respecOpen() {
    this.fresh(respecLegend);
    this.say(this.variant("legend.respec.open"), null, { el: respecLegend, priority: 2, force: true, context: { screen: "respec", event: "open" } });
  },
  respecReset() {
    this.say("legend.respec.reset.1", null, { el: respecLegend, priority: 2, force: true, context: { screen: "respec", event: "reset" } });
  },
  // (the respec closes: the line lands in the pause menu's text)
  respecApply(el) {
    this.say(this.variant("legend.respec.apply"), null, { el, context: { screen: "paused", event: "respec" } });
  },

  // ----------------------------------------------------------- The world --
  menuIntro(el) {
    this.say("legend.intro.menu.1", null, { el, context: { screen: "menu", event: "intro" } });
    legendIntro.maybePlay(); // the first menu of a session: the cold open over the city
  },
  // Once player 1's hero has landed (lives.js): a line for the run, or for the IC
  runStart() {
    this.bossesSeen = 0;
    const own = "legend.run." + skillIC();
    const group = this.group(own).length && Math.random() < 0.5 ? own : "legend.run";
    this.say(this.variant(group), null, { note: true, context: { screen: "game", event: "run-start" } });
  },
};

// ------------------------------------------------------------- Cold open ---
// The first time a player opens the game (once a session), THE LEGEND hails
// them over the city: his bust, a LEGEND // LINK panel and three short beats
// of backstory while the menu waits, dimmed, underneath. It never takes
// input: any key, click, tap, wheel or pad button skips it AND still does
// what it would have done, and it steps aside the moment anything else opens.
const LEGEND_INTRO = {
  key: "cp2d77-legend-intro", // sessionStorage: played this session
  delay: 350, // ms after the menu first shows
  hold: (text) => 600 + text.length * 28, // ms a beat stays after it's typed
  fade: 450, // ms to fade out (a skip is quicker)
};
const legendIntro = {
  el: document.getElementById("legend-intro"),
  bust: document.querySelector("#legend-intro .li-bust"),
  active: false,
  played: false,
  bustFailed: false,
  beat: 0,
  timer: 0,
  raf: 0,

  maybePlay() {
    if (this.played) return;
    this.played = true;
    try {
      if (sessionStorage.getItem(LEGEND_INTRO.key)) return;
      sessionStorage.setItem(LEGEND_INTRO.key, "1");
    } catch (err) {
      /* storage unavailable: once per page load */
    }
    // (opened in a background tab: it waits until someone's looking)
    const go = () => (this.timer = setTimeout(() => this.play(), LEGEND_INTRO.delay));
    if (document.hidden) document.addEventListener("visibilitychange", go, { once: true });
    else go();
  },

  // The menu must still be the only thing up: anything else ends the show
  menuUp() {
    return game.state === "menu" && !overlay.hidden && !document.querySelector(".overlay:not(#overlay):not([hidden])");
  },

  play() {
    if (!this.el || !this.menuUp()) return;
    this.active = true;
    this.beat = 0;
    narrator.fresh(this.el);
    this.el.classList.remove("li-out", "li-quick");
    this.el.hidden = false;
    this.fitArt(); // (once it has a size)
    document.body.classList.add("legend-intro-on");
    void this.el.offsetWidth; // (so the fade in runs)
    this.el.classList.add("li-in");
    ["keydown", "pointerdown", "wheel"].forEach((t) => window.addEventListener(t, this.onInput, { capture: true, passive: true }));
    this.raf = requestAnimationFrame(this.tick);
    this.next();
  },

  next() {
    const ids = narrator.group("legend.intro.cold");
    if (!this.active) return;
    if (this.beat >= ids.length) return this.end(false);
    const id = ids[this.beat++];
    const text = narrator.text(id);
    narrator.say(id, null, { el: this.el, priority: 2, force: true, hold: LEGEND_INTRO.hold(text), context: { screen: "menu", event: "cold-open", beat: this.beat } });
    this.timer = setTimeout(() => this.next(), Math.max(0, narrator.state(this.el).holdUntil - performance.now()));
  },

  // quick: a skip (a short fade) rather than the end of the last beat
  end(quick) {
    if (!this.active) return;
    this.active = false;
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    ["keydown", "pointerdown", "wheel"].forEach((t) => window.removeEventListener(t, this.onInput, { capture: true }));
    if (this.el._finish) this.el._finish();
    document.body.classList.remove("legend-intro-on");
    this.el.classList.remove("li-in");
    this.el.classList.add("li-out");
    this.el.classList.toggle("li-quick", !!quick);
    this.timer = setTimeout(() => {
      if (!this.active) this.el.hidden = true;
    }, quick ? 200 : LEGEND_INTRO.fade);
  },
  skip(instant) {
    this.end(true);
    if (instant && this.el) this.el.hidden = true;
  },

  onInput: () => legendIntro.skip(),
  // Every frame while it plays: a pad button or a screen opening ends it
  tick: () => {
    const self = legendIntro;
    if (!self.active) return;
    if (!self.menuUp() || padTouched()) return self.skip();
    self.raf = requestAnimationFrame(self.tick);
  },

  // His bust (192x240) at a whole number of device pixels per art pixel,
  // about two thirds of the stage's height (upright: under half, the panel
  // goes above); if it failed to load, his talking head (96x96) instead
  fitArt() {
    const img = this.bust;
    const broken = this.bustFailed || !img || (img.complete && !img.naturalWidth);
    this.el.classList.toggle("no-bust", broken);
    const [w, h] = broken ? [96, 96] : [192, 240];
    const art = broken ? this.el.querySelector(".li-art .legend-sprite") : img;
    const dpr = window.devicePixelRatio || 1;
    const stage = this.el.getBoundingClientRect(); // (the game's box, or the whole screen on a phone)
    const room = document.body.classList.contains("portrait") ? Math.min(stage.height * 0.4, stage.width * 0.8 * (h / w)) : stage.height * (broken ? 0.45 : 0.7);
    const k = Math.max(1, Math.floor((room / h) * dpr)) / dpr;
    art.style.width = w * k + "px";
    art.style.height = h * k + "px";
    this.el.style.setProperty("--li-art-w", w * k + "px");
    this.el.style.setProperty("--li-art-h", h * k + "px");
  },
};
if (legendIntro.bust)
  legendIntro.bust.addEventListener("error", () => {
    legendIntro.bustFailed = true;
    if (legendIntro.active) legendIntro.fitArt(); // the talking head stands in
  });

// Any button (or a stick pushed) on any pad
function padTouched() {
  let pads = [];
  try {
    pads = navigator.getGamepads ? navigator.getGamepads() : [];
  } catch (err) {
    /* no pads here */
  }
  for (const p of pads) {
    if (!p) continue;
    if (p.buttons.some((b) => b.pressed || b.value > 0.5)) return true;
    // (only a standard pad's sticks: other pads may rest an axis at -1)
    if (p.mapping === "standard" && p.axes.slice(0, 4).some((a) => Math.abs(a) > 0.6)) return true;
  }
  return false;
}

// ------------------------------------------------- The city's height bands --
// Going up (or back down) should feel like arriving somewhere: the first
// time this session a player arrives in a band of the city (CITY_ZONES,
// database.js), a small neon note names it. Arriving means standing on
// something in a different band than the last one stood on; where a hero
// lands (a run's drop, a respawn, a join) is just where they are. Never
// during a landing or a boss's entrance, and never over a pile of notes.
function cityZoneAt(y) {
  const h = (GROUND_Y - y) / Math.max(1, GROUND_Y - WORLD_TOP);
  let zone = CITY_ZONES[0];
  for (const z of CITY_ZONES) if (h >= z.from) zone = z;
  return zone;
}
const cityZones = {
  key: "cp2d77-zones", // sessionStorage: the bands already named this session
  seen: null,
  at: new Map(), // co-op player -> the band they last stood in

  load() {
    let ids = [];
    try {
      ids = JSON.parse(sessionStorage.getItem(this.key) || "[]");
    } catch (err) {
      /* storage unavailable: once per page load */
    }
    this.seen = new Set(Array.isArray(ids) ? ids : []);
  },
  // (main.js update, every frame)
  update() {
    if (game.state !== "playing") return;
    if (!this.seen) this.load();
    forEachPlayer((pc) => {
      if (!inWorld(pc) || intro.active) return this.at.delete(pc); // (landing: wherever they land is no news)
      if (!player.onGround || bossLocked() || neonNotes.length > 1) return;
      const z = cityZoneAt(player.y + player.h);
      const was = this.at.get(pc);
      this.at.set(pc, z.id);
      if (!was || was === z.id || !z.note || this.seen.has(z.id)) return;
      this.seen.add(z.id);
      try {
        sessionStorage.setItem(this.key, JSON.stringify([...this.seen]));
      } catch (err) {
        /* storage unavailable */
      }
      neonNote(`${z.name} // ${z.note}`, z.color, 4);
      neonNotes[neonNotes.length - 1].zone = z.id;
    });
  },
};

// THE LEGEND's talking head (img/legend2.png) failed: the older 5-frame sheet
// (img/legend.png) stands in (style.css, body.legend-v1)
function legendSheetFailed() {
  document.body.classList.add("legend-v1");
}
if (IMG.legend2.complete && !IMG.legend2.naturalWidth) legendSheetFailed();
else IMG.legend2.addEventListener("error", legendSheetFailed);

// ---------------------------------------------------------------- Wiring ---
const respecLegend = document.getElementById("legend-respec");

// Clicking a bubble finishes the line at once
document.querySelectorAll(".legend").forEach((el) =>
  el.addEventListener("click", () => {
    if (el._finish) el._finish();
  })
);

// Touch: a long press on a level-up card explains it; the tap that ends a
// long press doesn't install the card (a normal tap still does)
cardsEl.addEventListener("pointerdown", (e) => {
  const card = e.target.closest(".card");
  if (e.pointerType === "mouse" || !card || game.state !== "levelup") return;
  clearTimeout(narrator.press && narrator.press.timer);
  const press = { card, x: e.clientX, y: e.clientY, held: false };
  press.timer = setTimeout(() => {
    press.held = true;
    vibrate(12);
    narrator.levelUpFocus([...cardsEl.children].indexOf(card), "hold");
  }, 380);
  narrator.press = press;
});
cardsEl.addEventListener("pointermove", (e) => {
  const p = narrator.press;
  if (p && !p.held && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) clearTimeout(p.timer);
});
["pointerup", "pointercancel"].forEach((type) => cardsEl.addEventListener(type, () => narrator.press && clearTimeout(narrator.press.timer)));
cardsEl.addEventListener(
  "click",
  (e) => {
    const p = narrator.press;
    narrator.press = null;
    if (p && p.held && e.target.closest(".card") === p.card) {
      e.stopPropagation(); // capture phase: the card's own click (install) never runs
      e.preventDefault();
    }
  },
  true
);
cardsEl.addEventListener("contextmenu", (e) => e.target.closest(".card") && e.preventDefault());
