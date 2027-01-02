import belfry from './images/belfry.webp'
import billionaire from './images/billionaire.webp'
import hopscotch from './images/hopscotch.webp'
import magpie from './images/magpie.webp'
import moono from './images/moono.webp'
import moonquake from './images/moonquake.webp'
import multienvelope from './images/multienvelope.webp'
import panini from './images/panini.webp'
import polymoon from './images/polymoon.webp'
import quokka from './images/quokka.webp'
import squish from './images/squish.webp'
import studio from './images/studio.webp'
import toasty from './images/toasty.webp'
import trucks from './images/trucks.webp'

export interface Plugin {
  /** The release tag's prefix, the app's directory in MoonBase, and the page anchor. */
  id: string
  name: string
  kind: string
  description: string
  image: { src: string; width: number; height: number; alt: string }
  /** What to hear, by factory preset. An effect's or a modulator's start with the sound before it. Studio has none. */
  clips: string[]
}

const files = import.meta.glob<string>('./clips/*.mp3', { eager: true, query: '?url', import: 'default' })

/** As scripts/render-audio-clips.py names it. */
export const clipFile = (id: string, clip: string) => `${id}-${clip.toLowerCase().replaceAll(' ', '-')}.mp3`

export const clipUrl = (id: string, clip: string) => files[`./clips/${clipFile(id, clip)}`]

/** Each is an app too, for playing without a DAW. */
export const INSTRUMENTS: Plugin[] = [
  {
    id: 'moono',
    name: 'Moono',
    kind: 'Mono synth',
    description:
      'One voice for basses and leads: an oscillator, a sub, a filter, two envelopes, an LFO, a delay and a reverb. Drag the LFO or an envelope onto a knob to move it.',
    image: { src: moono, width: 1280, height: 879, alt: 'Moono’s editor, with a ringed planet over its knobs' },
    clips: ['Acid Bass', 'Wobble Bass', 'Pulse Lead', 'Dub Chime'],
  },
  {
    id: 'polymoon',
    name: 'Polymoon',
    kind: 'Poly synth',
    description:
      'Moono’s sound for chords: eight notes at once, two oscillators each, and an envelope of its own for the filter or anything else.',
    image: { src: polymoon, width: 1280, height: 856, alt: 'Polymoon’s editor, playing a chord' },
    clips: ['Warm Pad', 'Electric Keys', 'Trance Pluck', 'Moonlit Keys'],
  },
  {
    id: 'billionaire',
    name: 'Billionaire',
    kind: 'FM synth',
    description:
      'Electric pianos, bells, plucks and basses: four operators that modulate each other, then a filter, distortion, a delay and a reverb.',
    image: { src: billionaire, width: 1280, height: 894, alt: 'Billionaire’s editor, playing a note' },
    clips: ['Electric Piano', 'Crystal Bell', 'Serpent Bass', 'Rainy Piano'],
  },
  {
    id: 'moonquake',
    name: 'Moonquake',
    kind: 'Kick drum',
    description: 'One kick drum at a time, drawn as you shape it, from a clean thump to a folded, driven tail.',
    image: { src: moonquake, width: 1280, height: 749, alt: 'Moonquake’s editor, drawing a kick that dips after its click' },
    clips: ['Garage Knock', 'Psy Kick', 'Long 808'],
  },
  {
    id: 'trucks',
    name: 'Trucks',
    kind: 'Percussion synth',
    description: 'Noise and metal, shaped until they are hats, cymbals, claps, booms and rattles.',
    image: { src: trucks, width: 1280, height: 889, alt: 'Trucks’ editor, with a skateboard riding a bouncing hit' },
    clips: ['808 Kit', 'Trick Bag'],
  },
  {
    id: 'magpie',
    name: 'Magpie',
    kind: 'Sampler',
    description:
      'Drop a WAV or AIFF on it and play it across the keyboard, eight notes at a time, through a filter, a drive, an echo and a reverb. Until you do, it plays something shiny of its own, as in these clips.',
    image: { src: magpie, width: 1280, height: 1182, alt: 'Magpie’s editor, with a magpie walking along a looped recording' },
    clips: ['In the Chapel', 'Eighths', 'Slow Dawn'],
  },
]

export const EFFECTS: Plugin[] = [
  {
    id: 'quokka',
    name: 'Quokka',
    kind: 'Limiter',
    description:
      'For the end of a mix. Pull the threshold down and it gets louder, without going over the ceiling. The quokka is the sound; the beam over its head is the ceiling.',
    image: { src: quokka, width: 1216, height: 1056, alt: 'Quokka’s editor, with a quokka under a beam' },
    clips: ['Before', 'Streaming Master', 'Loud Master'],
  },
  {
    id: 'squish',
    name: 'Squish',
    kind: 'Compressor',
    description:
      'Turns down whatever is over the line, by as much as you like. Give it a sidechain, and a kick can duck a bass. The moon on its curve gets squashed too.',
    image: { src: squish, width: 1280, height: 741, alt: 'Squish’s editor, turning drums down' },
    clips: ['Before', 'Drum Snap'],
  },
  {
    id: 'panini',
    name: 'Panini',
    kind: 'Equalizer',
    description: 'Four bands, each a point to drag on the curve, over the spectrum of what comes out.',
    image: { src: panini, width: 1280, height: 738, alt: 'Panini’s editor, with a curve of four points' },
    clips: ['Before', 'Smile', 'Telephone'],
  },
  {
    id: 'toasty',
    name: 'Toasty',
    kind: 'Saturator and distortion',
    description: 'From a little warmth to fully burnt: tape, tube, clip and fold. The harder it is driven, the browner its toast.',
    image: { src: toasty, width: 1248, height: 1056, alt: 'Toasty’s editor, with bread browning in a toaster' },
    clips: ['Before', 'Golden Brown', 'Smoke Alarm'],
  },
  {
    id: 'hopscotch',
    name: 'Hopscotch',
    kind: 'Delay',
    description:
      'An echo that keeps to the song’s tempo. Each repeat is a square chalked where it lands, as big as it is loud, and a stone hops from one to the next.',
    image: { src: hopscotch, width: 1280, height: 949, alt: 'Hopscotch’s editor, with ten chalk squares getting smaller' },
    clips: ['Before', 'Side to Side', 'Dub Chamber'],
  },
  {
    id: 'belfry',
    name: 'Belfry',
    kind: 'Reverb',
    description:
      'From a broom cupboard to a cathedral. The tail is a flock of bats that leaves the bell for the moon. Turn up Bats and some of them climb, an octave at a time.',
    image: { src: belfry, width: 1280, height: 770, alt: 'Belfry’s editor, with bats flying from a bell to the moon' },
    clips: ['Before', 'Cathedral', 'Bats at Dusk'],
  },
]

/** They only move other plug-ins, so there is no app of one. */
export const MODULATORS: Plugin[] = [
  {
    id: 'multienvelope',
    name: 'MultiEnvelope',
    kind: 'Envelopes and LFOs',
    description:
      'Moves the knobs of other plug-ins, and makes no sound of its own. It has four envelopes, and four LFOs with waves, noise or chaos. Draw your own shape for any of them. Before is Polymoon on its own. In the other clips, MultiEnvelope moves its knobs.',
    image: { src: multienvelope, width: 1280, height: 723, alt: 'MultiEnvelope’s editor, with an envelope over what all eight outputs just did' },
    clips: ['Before', 'Pump', 'Steps'],
  },
]

/** The app that hosts the rest. */
export const WORKSTATION: Plugin[] = [
  {
    id: 'studio',
    name: 'MuchQ Studio',
    kind: 'App',
    description:
      "Make songs with any VST3 plug-in, such as the ones above. Tracks for notes and sound files, a piano roll, loops, a mixer that shows each track's latency, and curves that move any knob. It comes with no instruments.",
    image: { src: studio, width: 1280, height: 768, alt: 'MuchQ Studio, with synths and sound files on its tracks, over a mixer of them' },
    clips: [],
  },
]

export const PLUGINS = [...INSTRUMENTS, ...EFFECTS, ...MODULATORS]

/** What each window at the top of the page plays: its plug-in's part in one tune, `jungle-tune.mp3`. */
export const JUNGLE = [
  { id: 'hopscotch', label: 'Dub stabs' },
  { id: 'trucks', label: 'The break' },
  { id: 'belfry', label: 'Bats' },
  { id: 'moono', label: 'Reese bass' },
]
