"""Renders the sound clips on /audio by playing the released plug-ins.

    pip install pedalboard dawdreamer mido numpy     # and ffmpeg
    python scripts/render-audio-clips.py ~/.vst3

Takes the folder with the .vst3 bundles, and writes src/apps/audio/clips/<id>-<clip>.mp3.
Settings are copied from each plug-in's factory presets in MoonBase, by parameter id.
The jungle at the top of the page has sounds of its own.
"""

import re
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import dawdreamer
import numpy as np
import pedalboard
from mido import Message

RATE = 48000
OUT = Path(__file__).parent.parent / "src/apps/audio/clips"
LOUDNESS = -16.0  # LUFS
NEAR = 1.0  # How far short of it, in dB, nobody would notice.
PEAK = -1.5  # dBFS, with room for what MP3 adds
# Seconds rendered before the first note, and how many of them are kept. Sound on a file's
# first sample can lose its attack as playback starts.
EARLY = 1.0
KEPT = 0.15
BITRATE = "256k"  # At 128k, MP3 smears the attack of a kick.

# ---- Presets -------------------------------------------------------------------------------

HELD = (0.002, 0.5, 1.0, 0.03)


def operators(algorithm, ops, **rest):
    """A Billionaire sound: each operator is (ratio, level, envelope, wave)."""
    settings = {"algorithm": algorithm}
    for i, (ratio, level, envelope, *shape) in enumerate(ops, 1):
        coarse = int(ratio)
        settings |= {f"ratio_{i}": coarse, f"fine_{i}": ratio - max(coarse, 0.5), f"level_{i}": level}
        settings |= {f"wave_{i}": shape[0] if shape else 0}
        settings |= {f"{k}_{i}": v for k, v in zip(("attack", "decay", "sustain", "release"), envelope)}
    return settings | rest


PRESETS = {
    "Moono": {
        "Acid Bass": dict(cutoff=320, resonance=0.78, decay=0.22, sustain=0, release=0.08, glide=0.06, envelope_cutoff=3),
        "Wobble Bass": dict(sub_level=0.6, cutoff=350, resonance=0.5, sustain=1, rate=3, lfo_cutoff=2.2, envelope_cutoff=0),
        "Pulse Lead": dict(wave=1, width=0.6, glide=0.05, cutoff=4500, resonance=0.2, sustain=0.8, rate=5.2, lfo_tune=0.12, lfo_width=0.08),
        "Dub Chime": dict(level=-3, wave=1, width=0.7, cutoff=700, resonance=0.45, attack=0.002, decay=0.18, sustain=0, release=0.18, envelope_cutoff=2.5, delay_on=1, delay_feedback=0.6, delay_ping_pong=1, delay_mix=0.4, reverb_on=1, reverb_size=18, reverb_decay=3, reverb_mix=0.2),
    },
    "Polymoon": {
        "Warm Pad": dict(interval=0.1, cutoff=700, attack=0.8, sustain=0.9, release=1.8, attack_2=1.5, release_2=1.8, stereo=0.5, spread=0.8, lfo_cutoff=0.4, envelope_2_cutoff=1.2),
        "Electric Keys": dict(wave=2, wave_2=2, interval=12, level_2=0.35, cutoff=2200, attack=0.002, decay=1.8, sustain=0, release=0.35, decay_2=0.3, sustain_2=0, velocity=0.9, rate=4.5, lfo_spread=0.4, envelope_2_level_2=0.5),
        "Trance Pluck": dict(retrigger=1, unison=6, detune=18, interval=12, level_2=0.6, filter_slope=1, cutoff=600, resonance=0.15, attack=0.001, decay=0.6, sustain=0, release=0.35, attack_2=0.001, decay_2=0.22, sustain_2=0, spread=0.5, stereo=0.8, envelope_2_cutoff=4.2),
        "Moonlit Keys": dict(wave=2, wave_2=1, level_2=0.35, interval=12, cutoff=1600, attack=0.003, decay=0.9, sustain=0, release=0.5, stereo=0.4, delay_on=1, delay_feedback=0.45, delay_ping_pong=1, delay_mix=0.3, reverb_on=1, reverb_mix=0.2),
    },
    "Billionaire": {
        "Electric Piano": operators(
            4,
            [(1, 1, (0.001, 3.5, 0, 0.35)), (1, 0.36, (0.001, 1.8, 0, 0.3)), (1.002, 0.75, (0.001, 2.5, 0, 0.35)), (14, 0.3, (0.001, 0.35, 0, 0.2))],
            velocity=0.85, rate=4.5, lfo_spread=0.35,
        ),
        "Crystal Bell": operators(
            4,
            [(1, 0.9, (0.001, 6, 0, 3.5)), (7, 0.24, (0.001, 2.2, 0, 2)), (4.004, 0.4, (0.001, 4, 0, 3)), (3, 0.16, (0.001, 1.2, 0, 1))],
            level=-3, spread=0.9, velocity=0.8, rate=4, lfo_spread=0.4,
        ),
        # Its second LFO is synced. Plug-ins hear no tempo here, so this is that at 174 BPM.
        "Serpent Bass": operators(
            8,
            [(1, 1, HELD), (1, 0.65, HELD, 1), (2.009, 0.45, HELD), (1, 0.5, HELD, 2)],
            filter_type=4, filter_slope=0, filter_key_track=0, filter_drive=23, clean_sub=1, voice_mode=1, glide=0.03, velocity=0,
            level=-8.5, feedback=0.4, cutoff=700, resonance=0.3, spread=0.5, distortion=0.55, tone=7500,
            shape=3, run=2, rate=2.6, lfo_cutoff=-1.3, lfo_level_3=0.2,
            shape_2=5, rate_2=1.45, lfo_2_cutoff=0.5, lfo_2_tone=0.7, lfo_2_level_4=0.25, lfo_2_level_3=0.25,
        ),
        "Rainy Piano": operators(
            4,
            [(1, 1, (0.001, 3, 0, 0.4)), (1, 0.3, (0.001, 1.5, 0, 0.3)), (1.004, 0.75, (0.001, 2.2, 0, 0.4)), (14, 0.22, (0.001, 0.25, 0, 0.2))],
            level=-2, velocity=0.85, spread=0.4, delay_on=1, delay_feedback=0.45, delay_ping_pong=1, delay_mix=0.3, reverb_on=1, reverb_mix=0.25,
        ),
    },
    "Moonquake": {
        "Garage Knock": dict(harmonics=0.6, tune=61.7, drop=30, drop_time=0.05, drop_curve=0.3, hold=0.02, decay=0.2, decay_curve=0.4, click_type=0, click=0.6, click_tone=1200, click_decay=0.02),
        "Psy Kick": dict(tune=51.9, drop=68, drop_time=0.066, drop_curve=0.32, dip_start=0.51, dip_time=0.006, dip_level=0.27, dip_rise=0.019, hold=0.048, decay=0.02, decay_curve=0, click_type=0, click=0.25, click_tone=6000, click_decay=0.006, drive_type=1, drive=0),
        "Long 808": dict(tune=32.7, drop=28, drop_time=0.06, key_track=1, hold=0.15, decay=1.8, decay_curve=0.35, click=0.15, drive=5),
    },
    "Trucks": {
        "808 Closed Hat": dict(noise_level=0, metal_level=0.9, metal_decay=0.08),
        "808 Open Hat": dict(noise_level=0, metal_level=0.85, metal_decay=0.6, choke=1),
        "808 Cowbell": dict(noise_level=0, metal_kind=2, metal_level=0.6, metal_type=2, metal_slope=0, metal_cutoff=850, metal_resonance=0.1, metal_decay=0.35, metal_curve=0.75, key_track=1),
        "808 Clap": dict(level=0, noise_level=0.85, noise_type=2, noise_slope=0, noise_cutoff=1000, noise_resonance=0.35, noise_hits=4, noise_gap=0.01, noise_decay=0.22, noise_curve=0.8, metal_level=0, drive=4),
        "808 Boom": dict(noise_level=0, metal_level=0, boom_level=0.65, boom_pitch=65.41, boom_drop=18, boom_drop_time=0.03, boom_decay=1.6, boom_curve=0.3, key_track=1),
        "Trick Bag": dict(level=0, noise_level=0.6, noise_cutoff=1800, noise_type=2, noise_decay=0.09, metal_level=0.45, metal_kind=3, metal_cutoff=1500, metal_decay=0.12, shell_material=2, shell_mix=0.6, shell_pitch=500, shell_ring=0.25, shape=4, run=2, rate=0.05, lfo_shell_pitch=1.8, lfo_noise_cutoff=1.5, lfo_metal_pitch=14),
    },
    # These play the recording it opens with. `echo_sync` 8 is a dotted eighth.
    "Magpie": {
        "In the Chapel": dict(reverb=0.5, reverb_size=14, reverb_decay=2.8),
        "Eighths": dict(decay=0.4, sustain=0, echo=0.6, echo_sync=8, echo_feedback=0.45, reverb=0.15),
        "Slow Dawn": dict(loop=1, attack=0.9, release=1.5, cutoff=2500, reverb=0.6, reverb_size=26, reverb_decay=5, velocity_cutoff=1.5),
    },
    "Squish": {
        "Drum Snap": dict(ratio=4, knee=3, attack=0.03, release=0.08, low_cut=80, makeup=4),
    },
    "Panini": {
        "Smile": dict(low_freq=90, low_gain=4, low_mid_freq=600, low_mid_gain=-2.5, low_mid_width=2, high_gain=4),
        "Telephone": dict(low_shape=3, low_freq=400, high_mid_freq=1500, high_mid_gain=6, high_mid_width=1.2, high_shape=3, high_freq=3200),
    },
    "Toasty": {
        "Golden Brown": dict(drive=14, shape=1, tone=9000),
        "Smoke Alarm": dict(drive=36, shape=2),
    },
    # `note` is the length it syncs to: 5 is a dotted quarter, and 9 an eighth.
    "Hopscotch": {
        "Side to Side": dict(note=9, feedback=0.55, low_cut=180, high_cut=7000, ping_pong=1),
        "Dub Chamber": dict(note=5, feedback=0.78, low_cut=300, high_cut=1800, mix=0.45),
    },
    "Belfry": {
        "Cathedral": dict(size=32, decay=6.5, pre_delay=0.045, damping=0.6, mix=0.35),
        "Bats at Dusk": dict(size=18, decay=6, damping=0.2, low_cut=140, flutter=0.35, bats=0.35, mix=0.4),
    },
    # A sync of 8 is a quarter, 11 an eighth and 14 a sixteenth.
    "MultiEnvelope": {
        "Pump": dict(lfo1_shape=3, lfo1_sync=8, lfo1_polarity=1, lfo2_shape=2, lfo2_sync=11, lfo2_polarity=1),
        "Steps": dict(lfo1_shape=5, lfo1_sync=14, lfo2_shape=9, lfo2_sync=8, env1_attack=0.001, env1_decay=0.08, env1_sustain=0),
    },
    "Quokka": {
        "Streaming Master": dict(threshold=-6),
        "Loud Master": dict(threshold=-10, ceiling=-0.5),
    },
}

# ---- Playing them --------------------------------------------------------------------------

# How JUCE writes bytes as text: six bits at a time, from the lowest.
DIGITS = ".ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"


def from_text(text):
    size, digits = text.split(".", 1)
    bits = sum(DIGITS.index(c) << 6 * i for i, c in enumerate(digits))
    return bits.to_bytes(len(digits) * 6 // 8 + 1, "little")[: int(size)]


def to_text(data):
    bits = int.from_bytes(data, "little")
    return f"{len(data)}." + "".join(DIGITS[bits >> 6 * i & 63] for i in range(-(-len(data) * 8 // 6)))


def boxed(xml):
    return b"VC2!" + struct.pack("<I", len(xml)) + xml + b"\0"


def unboxed(data):
    size = struct.unpack("<I", data[4:8])[0]
    return data[8 : 8 + size], data[9 + size :]


def load(bundles, plugin, settings):
    """The plug-in with these settings, through the state a DAW would save."""
    found = pedalboard.load_plugin(str(bundles / f"{plugin}.vst3"))
    outer, _ = unboxed(found.raw_state)
    text = re.search(rb"<IComponent>(.*?)</IComponent>", outer).group(1)
    xml, rest = unboxed(from_text(text.decode()))
    for name, value in settings.items():
        xml, count = re.subn(rf'(id="{name}" value=")[^"]*'.encode(), rf"\g<1>{value}".encode(), xml)
        if count != 1:
            raise SystemExit(f"{plugin} has no {name}")
    found.raw_state = boxed(outer.replace(text, to_text(boxed(xml) + rest).encode()))
    saved = from_text(re.search(rb"<IComponent>(.*?)</IComponent>", found.raw_state).group(1).decode())
    for name, value in settings.items():
        kept = float(re.search(rf'id="{name}" value="([^"]*)'.encode(), saved).group(1))
        if abs(kept - value) > 0.01 * max(1, abs(value)):
            raise SystemExit(f"{plugin}: {name} is {kept}, not {value}")
    return found


def play(bundles, plugin, preset, bpm, beats, notes):
    """`preset` is one's name, or settings. `notes` are (beat, length in beats, pitch or pitches, velocity)."""
    messages = []
    for start, length, pitches, velocity in notes:
        for pitch in [pitches] if isinstance(pitches, int) else pitches:
            messages.append(Message("note_on", note=pitch, velocity=velocity, time=EARLY + start * 60 / bpm))
            messages.append(Message("note_off", note=pitch, time=EARLY + (start + length) * 60 / bpm))
    # A note that ends as another starts ends first.
    messages.sort(key=lambda m: (m.time, m.type == "note_on"))
    settings = preset if isinstance(preset, dict) else PRESETS[plugin][preset]
    return load(bundles, plugin, settings)(messages, duration=EARLY + beats * 60 / bpm, sample_rate=RATE)


# ---- The clips -----------------------------------------------------------------------------


def steps(pattern, pitch=60, length=0.25):
    """Sixteenths: X is an accent, x a hit, o a soft one."""
    loud = {"X": 120, "x": 95, "o": 60}
    return [(i / 4, length, pitch, loud[c]) for i, c in enumerate(pattern) if c in loud]


def line(pitches, length=0.22, each=0.25):
    return [(i * each, length, p, 112 if i % 4 == 0 else 90) for i, p in enumerate(pitches) if p]


CHORDS = [(57, 60, 64, 67), (53, 57, 60, 64), (48, 55, 60, 64), (55, 59, 62, 65)]
PLUCKS = [(69, 72, 76), (65, 69, 72), (67, 72, 76), (67, 71, 74)]


def synths(bundles):
    def clip(plugin, preset, bpm, beats, notes):
        return plugin.lower(), preset, play(bundles, plugin, preset, bpm, beats, notes)

    acid = [33, 33, 45, 33, 36, 33, 0, 45, 33, 43, 33, 0, 40, 33, 48, 45]
    # An overlap glides.
    yield clip("Moono", "Acid Bass", 128, 14, [(s, 0.3 if i % 4 == 2 else 0.18, p, v) for i, (s, _, p, v) in enumerate(line(acid * 3))])
    yield clip("Moono", "Wobble Bass", 90, 9, [(0, 1.9, 45, 110), (2, 1.9, 48, 110), (4, 1.9, 43, 110), (6, 2, 45, 110)])
    lead = [(0, 1.5, 69), (1.5, 0.5, 72), (2, 1, 76), (3, 1, 74), (4, 1.5, 72), (5.5, 0.5, 71), (6, 2.5, 69)]
    yield clip("Moono", "Pulse Lead", 100, 10, [(*note, 100) for note in lead])
    # Synced delays are at the 120 BPM a plug-in assumes when it hears no tempo.
    yield clip("Moono", "Dub Chime", 120, 15, [(s, 0.25, p, v) for s, p, v in [(0, 57, 110), (1.5, 60, 85), (4, 64, 110), (5.5, 62, 85), (8, 57, 110), (9.5, 55, 85), (10, 60, 100)]])

    yield clip("Polymoon", "Warm Pad", 80, 11, [(i * 2, 2, c, 90) for i, c in enumerate(CHORDS)])
    yield clip("Polymoon", "Electric Keys", 92, 10, [(i * 2 + at, 0.9 if at else 1.4, c, v) for i, c in enumerate(CHORDS) for at, v in ((0, 100), (1.5, 70))])
    yield clip("Polymoon", "Trance Pluck", 138, 18, [(i * 4 + s, 0.2, c, v) for i, c in enumerate(PLUCKS) for s, _, _, v in steps("X.xX..x.X.xX.xx.")])
    yield clip("Polymoon", "Moonlit Keys", 120, 18, [(i * 4 + at, n, c, v) for i, c in enumerate(CHORDS) for at, n, v in ((0, 0.7, 100), (1.5, 0.4, 75), (2.5, 1.4, 85))])

    yield clip("Billionaire", "Electric Piano", 84, 10, [(i * 2 + at, n, c, v) for i, c in enumerate(CHORDS) for at, n, v in ((0, 1.3, 105), (1.5, 0.45, 65))])
    yield clip("Billionaire", "Crystal Bell", 90, 10, [(i * 0.5, 1, p, 100 - 8 * (i % 3)) for i, p in enumerate([76, 83, 88, 81, 84, 91, 79, 86, 83, 88, 76, 84])])
    yield clip("Billionaire", "Serpent Bass", 174, 17, [(s, n, p, 110) for s, n, p in [(0, 1.4, 29), (1.5, 0.9, 29), (2.5, 1.4, 32), (4, 2.4, 29), (6.5, 1.4, 27), (8, 1.4, 29), (9.5, 0.9, 41), (10.5, 1.4, 32), (12, 4, 29)]])
    yield clip("Billionaire", "Rainy Piano", 120, 18, [(i * 4 + at, n, p, v) for i, c in enumerate(CHORDS) for at, n, p, v in ((0, 1.8, c, 105), (2, 0.4, c[2] + 12, 75), (2.5, 0.4, c[3] + 12, 65))])

    yield clip("Moonquake", "Garage Knock", 130, 9, steps("X.....x...X....." * 2))
    yield clip("Moonquake", "Psy Kick", 145, 12, steps("X...X...X...X..." * 2 + "X...X...X.X.X.XX"))
    # An octave above its tuning, which is too low for a phone or laptop.
    yield clip("Moonquake", "Long 808", 80, 9, [(s, n, p, 110) for s, n, p in [(0, 1.5, 48), (1.5, 0.5, 48), (2, 1.5, 51), (3.5, 0.5, 46), (4, 1.5, 48), (5.5, 0.5, 55), (6, 2, 43)]])

    kit = [("808 Boom", steps("X.....x...x.....", 60, 0.5), 1), ("808 Clap", steps("....X.......X..."), 0.8), ("808 Closed Hat", steps("x.xxx.xox.xx..xo"), 0.5), ("808 Open Hat", steps("............x..."), 0.4), ("808 Cowbell", steps("..x..x....x..x..", 60), 0.4)]
    kit = [(preset, [(s + bar * 4, *rest) for bar in (0, 1) for s, *rest in notes], gain) for preset, notes, gain in kit]
    yield "trucks", "808 Kit", sum(gain * play(bundles, "Trucks", preset, 96, 10, notes) for preset, notes, gain in kit)
    yield clip("Trucks", "Trick Bag", 104, 9, steps("X.xoX.xxXoxxX.xx" * 2))

    yield clip("Magpie", "In the Chapel", 100, 12, [(i * 0.5, 0.5, p, 105 - 12 * (i % 3)) for i, p in enumerate([60, 67, 72, 64, 67, 76, 65, 69, 72, 62, 67, 71, 60, 64, 67, 72])])
    yield clip("Magpie", "Eighths", 120, 16, [(s, 0.25, p, v) for s, p, v in [(0, 60, 110), (1, 67, 90), (2.5, 72, 100), (4, 57, 110), (5, 64, 90), (6.5, 69, 100), (8, 65, 110), (9, 72, 90), (10.5, 67, 100), (12, 60, 110)]])
    yield clip("Magpie", "Slow Dawn", 80, 12, [(i * 2, 2, c, 95) for i, c in enumerate(CHORDS)])


def loops(bundles):
    """What goes into the effects, all of it from the synths."""
    bpm, beats = 112, 12

    def bars(notes, every=4):
        return [(s + at, *rest) for at in range(0, beats, every) for s, *rest in notes]

    drums = (
        at_peak(play(bundles, "Moonquake", "Garage Knock", bpm, beats, bars(steps("X.....x.X......."))), -6),
        at_peak(play(bundles, "Trucks", "808 Clap", bpm, beats, bars(steps("....X.......X..."))), -9),
        at_peak(play(bundles, "Trucks", "808 Closed Hat", bpm, beats, bars(steps("x.xox.xox.xox.xx"))), -18),
    )
    bass = play(bundles, "Moono", "Acid Bass", bpm, beats, bars(line([33, 0, 33, 45, 0, 33, 36, 0, 33, 0, 31, 33, 0, 43, 45, 0])))
    keys = play(bundles, "Billionaire", "Electric Piano", bpm, beats, [(i * 4 + at, n, c, v) for i, c in enumerate(CHORDS[:3]) for at, n, v in ((0, 2, 100), (2.5, 1, 75))])
    # At 120 BPM for the synced delay, with gaps for the echoes.
    stabs = [(s, 0.4, CHORDS[c], v) for s, c, v in ((0, 0, 110), (1.5, 0, 80), (4, 1, 110), (5.5, 1, 80), (8, 2, 110))]
    return {
        "stabs": at_peak(play(bundles, "Billionaire", "Electric Piano", 120, 13, stabs), -12),
        "drums": at_peak(sum(drums), -3),
        # Toasty's drive is matched in loudness for peaks around here.
        "keys": at_peak(keys, -12),
        "mix": at_peak(sum(drums) + at_peak(bass, -10) + at_peak(keys, -10), -3),
    }


def effects(bundles):
    sources = loops(bundles)
    for plugin, source in (("Quokka", "mix"), ("Squish", "drums"), ("Panini", "mix"), ("Toasty", "keys"), ("Hopscotch", "stabs"), ("Belfry", "stabs")):
        yield plugin.lower(), "Before", sources[source]
        for preset in PRESETS[plugin]:
            yield plugin.lower(), preset, load(bundles, plugin, PRESETS[plugin][preset])(sources[source], RATE)


def moved(bundles, plugin, settings, notes, bpm, beats, moves=()):
    """Every output of the plug-in, as `moves` move its knobs: each is (knob, signal, depth),
    and a depth of 1 is the knob's whole range. pedalboard hears only the first two outputs."""
    engine = dawdreamer.RenderEngine(RATE, 64)
    engine.set_bpm(bpm)
    found = engine.make_plugin_processor(plugin, str(bundles / f"{plugin}.vst3"))
    with tempfile.NamedTemporaryFile() as state:
        state.write(load(bundles, plugin, settings).raw_state)
        state.flush()
        found.load_state(state.name)
    knobs = {knob["name"]: knob["index"] for knob in found.get_parameters_description()}
    for name, signal, depth in moves:
        rest = found.get_parameter(knobs[name])
        found.set_automation(knobs[name], np.clip(rest + depth * signal, 0, 1).astype("float32"))
    for start, length, pitches, velocity in notes:
        for pitch in pitches:
            found.add_midi_note(pitch, velocity, EARLY + start * 60 / bpm, length * 60 / bpm)
    engine.load_graph([(found, [])])
    engine.render(EARLY + beats * 60 / bpm)
    return found.get_audio()


def modulators(bundles):
    bpm, beats = 120, 18
    chords = [(i * 4, 4, c, 95) for i, c in enumerate(CHORDS)]
    pad = dict(interval=0.1, level_2=0.8, cutoff=900, resonance=0.25, filter_slope=1, attack=0.02, sustain=1, release=0.4, stereo=0.8, spread=0.8)

    def lfos(preset):
        """The first two. Its outputs are a silent pair, four envelopes, then the LFOs."""
        return moved(bundles, "MultiEnvelope", PRESETS["MultiEnvelope"][preset], chords, bpm, beats)[6:8]

    def clip(name, *moves):
        return "multienvelope", name, moved(bundles, "Polymoon", pad, chords, bpm, beats, moves)

    yield clip("Before")
    swell, gate = lfos("Pump")
    yield clip("Pump", ("Level", swell - 1, 0.55), ("Cutoff", gate, 0.14))
    steps, coin = lfos("Steps")
    yield clip("Steps", ("Cutoff", steps, 0.24), ("Resonance", coin, 0.25))


# Sounds for jungle(), which no plug-in comes with.
SNARE = dict(level=-1.5, noise_level=0.5, noise_cutoff=900, noise_colour=0.3, noise_decay=0.17, noise_curve=0.5, metal_level=0, boom_level=0.55, boom_pitch=205, boom_drop=12, boom_drop_time=0.02, boom_decay=0.11, drive=7, key_track=1)
BREAK = {
    "kick": dict(noise_level=0.12, noise_cutoff=2500, noise_decay=0.012, metal_level=0, boom_level=0.8, boom_pitch=58, boom_drop=30, boom_drop_time=0.035, boom_decay=0.24, boom_curve=0.5, drive=5),
    "snare": SNARE,
    "ghost": SNARE | dict(noise_decay=0.07, boom_decay=0.06, drive=2),
    "ride": dict(level=-2, noise_level=0, metal_kind=1, metal_level=0.8, metal_cutoff=6000, metal_decay=0.14),
    "crash": dict(level=-10, noise_level=0.45, noise_cutoff=1000, noise_decay=1.9, noise_curve=0.7, metal_level=0.5, metal_kind=3, metal_pitch=9, metal_cutoff=900, metal_decay=2.2, metal_curve=0.65, width=0.7),
}
REESE = dict(unison=2, detune=28, sub_shape=2, sub_level=0.3, glide=0.05, filter_slope=1, cutoff=1500, resonance=0.15, filter_drive=10, attack=0.004, sustain=1, release=0.12, rate=0.25, level=-7, lfo_width=0, lfo_cutoff=1, envelope_cutoff=0)

# Panini on each part. The snare's body is around 200 Hz, so the others make room there and
# the rest stays off the bass. A shape of 2 or 3 cuts all beyond its frequency, 3 more steeply.
ROOM = {
    "drums": dict(low_shape=2, low_freq=30, low_mid_freq=320, low_mid_gain=-3, low_mid_width=1.2, high_mid_freq=4500, high_mid_gain=3, high_freq=9000, high_gain=2),
    "bass": dict(low_shape=3, low_freq=38, low_mid_freq=230, low_mid_gain=-5, low_mid_width=1.4, high_shape=2, high_freq=5000),
    "stabs": dict(low_shape=3, low_freq=220, low_mid_freq=450, low_mid_gain=-2, high_mid_freq=2500, high_mid_gain=3),
    "bats": dict(low_shape=3, low_freq=250, low_mid_freq=450, low_mid_gain=-3, high_freq=6000, high_gain=2),
}


def jungle(bundles):
    """A tune for the top of the page, and a plug-in at a time from it. All the drums are Trucks."""
    bpm, beats = 165, 25.5

    def part(plugin, preset, notes):
        return play(bundles, plugin, preset, bpm, beats, notes)

    def through(plugin, settings, sound):
        return load(bundles, plugin, settings)(np.array(np.broadcast_to(sound, (2, sound.shape[1])), dtype="float32"), RATE)

    def pan(sound, where):
        """`where` is -1 for the left to 1 for the right, or an array of them over time."""
        angle = (np.asarray(where) + 1) * np.pi / 4
        return sound * np.sqrt(2) * np.stack([np.broadcast_to(side, sound.shape[1]) for side in (np.cos(angle), np.sin(angle))])

    def bars(*patterns):
        # Off-beat sixteenths come late, for the shuffle of a played break.
        return [(b * 4 + s + (0.03 if s * 4 % 2 else 0), 0.2, p, v) for b, pattern in enumerate(patterns) for s, _, p, v in steps(pattern)]

    def ringing(sound):
        """With its last beat, from 16, left ringing in a hall."""
        time = (np.arange(sound.shape[1]) / RATE - EARLY) * bpm / 60
        send = sound * np.interp(time, [15.98, 16, 17, 17.5], [0, 1, 1, 0])
        return at_peak(sound + 1.5 * through("Belfry", dict(size=26, decay=4.5, pre_delay=0.02, damping=0.45, low_cut=200, mix=1), send), -1)

    def mix(**levels):
        return at_peak(sum(parts[name] * 10 ** ((level - loudness(parts[name])) / 20) for name, level in levels.items()), -1)

    last = (16, 0.2, 60, 122)
    # A few snares that climb a little, from the left to the right.
    fill = [(14.5, 0.2, 60, 90), (15.25, 0.2, 61, 70), (15.5, 0.2, 62, 80), (15.75, 0.2, 63, 90)]
    across = np.interp(np.arange(int((EARLY + beats * 60 / bpm) * RATE)) / RATE, [EARLY + s * 60 / bpm for s in (14.5, 15.9)], [-0.4, 0.4])
    rides = bars(*["x.o.x.o.x.o.x.o."] * 4)
    # Each is its peak, its place and its notes. The kick and the snare stay in the middle.
    drums = [
        ("kick", -8, 0, bars("X.x.......xx....", "X.x.......x.....", "X.x...x...xx....", "X.x.......X.....") + [last]),
        ("snare", -3, 0, bars("....X.......X...", "....X.........X.", "....X.......X...", "....X...........") + [last]),
        ("snare", -8, across, fill),
        ("ghost", -11, -0.5, bars(".......o.o.....o", ".......o.o......", ".......o.o.....o", ".......o........")),
        ("ride", -13, -0.6, rides[::2]),
        ("ride", -15, 0.6, rides[1::2]),
        ("crash", -17, 0, [(0, 1, 60, 100), (16, 1, 60, 110)]),
    ]
    drums = at_peak(sum(pan(at_peak(part("Trucks", BREAK[name], notes), db), where) for name, db, where, notes in drums), -4)
    # A sampler's grit, and one room round all of it.
    drums = through("Toasty", dict(drive=9, shape=1, tone=9500), drums)
    drums = through("Squish", dict(ratio=4, knee=3, attack=0.02, release=0.08, threshold=-18), drums)
    drums = through("Belfry", dict(size=6, decay=0.5, damping=0.5, low_cut=250, mix=0.12), drums)

    bass = [(0, 3.4, 41, 110), (3.5, 0.45, 44, 100), (4, 3, 41, 110), (7, 0.9, 39, 105), (8, 3.4, 37, 110), (11.5, 0.45, 41, 100), (12, 2.4, 39, 110), (14.5, 1.4, 36, 110), (16, 1, 41, 110)]
    chords = [(53, 60, 63, 67, 72), (49, 56, 60, 63, 68), (51, 58, 61, 65, 70), (48, 55, 58, 63, 67)]
    pad = part("Polymoon", PRESETS["Polymoon"]["Warm Pad"] | dict(stereo=1), [(i * 4, 4, c, 90) for i, c in enumerate(chords)] + [(16, 1.5, chords[0], 90)])
    stabs = part("Billionaire", "Electric Piano", [(s, 0.3, chords[c], v) for s, c, v in ((0, 0, 115), (1.5, 0, 90), (8, 1, 115), (9.5, 1, 90), (16, 0, 110))])
    # A dotted eighth, by the clock, as plug-ins hear no tempo here.
    dub = dict(note=0, time=0.75 * 60 / bpm, feedback=0.68, low_cut=300, high_cut=2400, ping_pong=1, mix=0.45)
    # Moono is in the middle, so a wide Reese is three: one below 150 Hz, and one a side above.
    middle = through("Panini", dict(high_shape=3, high_freq=150), part("Moono", REESE, bass))
    sides = [pan(through("Panini", dict(low_shape=3, low_freq=150), part("Moono", REESE | dict(detune=cents, rate=rate), bass)), where) for cents, rate, where in ((28, 0.25, -0.8), (35, 0.31, 0.8))]
    parts = {
        "drums": drums,
        "bass": middle + 0.7 * sum(sides),
        "stabs": through("Hopscotch", dub, stabs),
        "bats": through("Belfry", PRESETS["Belfry"]["Bats at Dusk"], pad),
    }
    parts = {name: through("Panini", ROOM[name], sound) for name, sound in parts.items()}
    yield "jungle", "trucks", ringing(parts["drums"])
    yield "jungle", "moono", ringing(mix(drums=-18, bass=-19))
    yield "jungle", "hopscotch", ringing(mix(drums=-20, stabs=-18))
    yield "jungle", "belfry", ringing(mix(drums=-20, bats=-18.5))
    yield "jungle", "tune", through("Quokka", dict(threshold=-7, ceiling=-1), ringing(mix(drums=-17, bass=-20, stabs=-24, bats=-24)))


# ---- Finishing -----------------------------------------------------------------------------


def peak_db(sound):
    return 20 * np.log10(np.abs(sound).max())


def at_peak(sound, db):
    return sound * 10 ** ((db - peak_db(sound)) / 20)


def write_wave(path, sound):
    with wave.open(str(path), "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes((np.clip(sound, -1, 1).T * 32767).astype("<i2").tobytes())


def loudness(sound):
    with tempfile.NamedTemporaryFile(suffix=".wav") as file:
        write_wave(file.name, at_peak(sound, 0))
        said = subprocess.run(["ffmpeg", "-hide_banner", "-i", file.name, "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True, check=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", said)[-1]) + peak_db(sound)


def finish(sound, gain_db):
    sound = sound[:, int((EARLY - KEPT) * RATE) :]
    sound = np.broadcast_to(sound, (2, sound.shape[1])) * 10 ** (gain_db / 20)
    fade = int(0.4 * RATE)
    return sound * np.concatenate([np.ones(sound.shape[1] - fade), np.cos(np.linspace(0, np.pi / 2, fade)) ** 2])


def loudest(sound):
    """How loud it can be made, up to LOUDNESS, before its peaks are too high."""
    return min(LOUDNESS, loudness(sound) + PEAK - peak_db(sound))


def limited(bundles, sound):
    """With its few highest peaks held down, if they keep it from near LOUDNESS."""
    if loudest(sound) >= LOUDNESS - NEAR:
        return sound
    sound = at_peak(sound, 0)
    for _ in range(3):  # As holding peaks down makes it a little quieter too.
        short = LOUDNESS - loudest(sound)
        sound = at_peak(load(bundles, "Quokka", dict(ceiling=-1, threshold=-1 - short))(sound, RATE), 0)
    return sound


def effect_gains(id, sounds):
    # A limiter is for making things louder, so its clips keep their levels. The others are
    # matched, or whichever is louder would seem better.
    if id == "quokka":
        return [min(loudest(s) - loudness(s) for s in sounds)] * len(sounds)
    level = min(loudest(s) for s in sounds)
    return [level - loudness(s) for s in sounds]


def main():
    bundles = Path(sys.argv[1]).expanduser()
    OUT.mkdir(exist_ok=True)
    clips = []
    for id, name, sound in [*synths(bundles), *jungle(bundles)]:
        sound = limited(bundles, sound)
        level = loudest(sound)
        if level < LOUDNESS - NEAR:
            raise SystemExit(f"{id} {name} only gets to {level:.1f} LUFS, quieter than the others")
        clips.append((id, name, sound, level - loudness(sound)))
    processed = [*effects(bundles), *modulators(bundles)]
    for id in dict.fromkeys(id for id, *_ in processed):
        group = [clip for clip in processed if clip[0] == id]
        clips += [(*clip, gain) for clip, gain in zip(group, effect_gains(id, [s for *_, s in group]))]
    for id, name, sound, gain in clips:
        path = OUT / f"{id}-{name.lower().replace(' ', '-')}.mp3"
        with tempfile.NamedTemporaryFile(suffix=".wav") as file:
            write_wave(file.name, finish(sound, gain))
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", file.name, "-map_metadata", "-1", "-fflags", "+bitexact", "-b:a", BITRATE, str(path)], check=True)
        print(f"{path.name}: {path.stat().st_size // 1000} kB")


main()
