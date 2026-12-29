import billionaire from './images/billionaire.webp'
import moono from './images/moono.webp'
import moonquake from './images/moonquake.webp'
import polymoon from './images/polymoon.webp'
import quokka from './images/quokka.webp'
import squish from './images/squish.webp'
import trucks from './images/trucks.webp'

export interface Plugin {
  /** The release tag's prefix, the app's directory in MoonBase, and the page anchor. */
  id: string
  name: string
  kind: string
  description: string
  image: { src: string; width: number; height: number; alt: string }
}

export const PLUGINS: Plugin[] = [
  {
    id: 'moono',
    name: 'Moono',
    kind: 'Mono synth',
    description:
      'One voice for basses and leads: an oscillator, a sub, a filter, two envelopes and an LFO. Drag the LFO or an envelope onto a knob to move it.',
    image: { src: moono, width: 1280, height: 853, alt: 'Moono’s editor, with a ringed planet over its knobs' },
  },
  {
    id: 'polymoon',
    name: 'Polymoon',
    kind: 'Poly synth',
    description:
      'Moono’s sound for chords: eight notes at once, two oscillators each, and an envelope of its own for the filter or anything else.',
    image: { src: polymoon, width: 1280, height: 798, alt: 'Polymoon’s editor, playing a chord' },
  },
  {
    id: 'billionaire',
    name: 'Billionaire',
    kind: 'FM synth',
    description:
      'Electric pianos, bells, plucks and basses: four operators that modulate each other, then a filter and distortion.',
    image: { src: billionaire, width: 1280, height: 837, alt: 'Billionaire’s editor, playing a note' },
  },
  {
    id: 'moonquake',
    name: 'Moonquake',
    kind: 'Kick drum',
    description: 'One kick drum at a time, drawn as you shape it, from a clean thump to a folded, driven tail.',
    image: { src: moonquake, width: 1280, height: 895, alt: 'Moonquake’s editor, drawing a kick' },
  },
  {
    id: 'trucks',
    name: 'Trucks',
    kind: 'Percussion synth',
    description: 'Noise and metal, shaped until they are hats, cymbals, claps, booms and rattles.',
    image: { src: trucks, width: 1280, height: 889, alt: 'Trucks’ editor, with a skateboard riding a bouncing hit' },
  },
  {
    id: 'quokka',
    name: 'Quokka',
    kind: 'Limiter',
    description:
      'For the end of a mix. Pull the threshold down and it gets louder, without going over the ceiling. The quokka is the sound; the beam over its head is the ceiling.',
    image: { src: quokka, width: 1216, height: 1056, alt: 'Quokka’s editor, with a quokka under a beam' },
  },
  {
    id: 'squish',
    name: 'Squish',
    kind: 'Compressor',
    description:
      'Evens out a voice, a bass or a whole mix, and with a sidechain, ducks one track for another. The jelly sits on the curve and is squashed as the sound is.',
    image: { src: squish, width: 1280, height: 741, alt: 'Squish’s editor, with a jelly squashed on a curve' },
  },
]
