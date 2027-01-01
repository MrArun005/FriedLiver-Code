"""One trial of Kyutai's Moshi (MLX, 4 bits) as a full-duplex talker: loads the official weights, plays it synthetic
speech frame by frame (80 ms each), and prints how long each step took, how much memory it used, when it made sound and
what it said. Nothing here is part of FriedLiver; .github/workflows/moshi-trial.yml runs it on CI.

  moshi-trial.py talk <weights dir> <wavs dir> [a|b|c|d|e]   the conversation model, one group of conversations or all
  moshi-trial.py hear <weights dir> <wavs dir>     Kyutai's streaming speech-to-text, which would have to run beside it
"""
import json
import os
import resource
import subprocess
import sys
import time

import mlx.core as mx
import mlx.nn as nn
import numpy as np
import rustymimi
import sentencepiece
import sphn
from moshi_mlx import models, utils

RATE, FRAME = 24000, 1920
FRAME_MS = 80
LOUD = 0.01  # RMS of a frame that counts as sound
START = time.time()
PARTS = {}
BUDGET_S = float(os.environ.get('TRIAL_BUDGET_S', '840'))


def say(*parts):
    print(*parts, flush=True)


def memory(label):
    # On a Mac ru_maxrss is in bytes, elsewhere in KiB.
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1 if sys.platform == 'darwin' else 1024)
    swap = ''
    if sys.platform == 'darwin':
        swap = subprocess.run(['sysctl', '-n', 'vm.swapusage'], capture_output=True, text=True).stdout.strip()
    say(f'MEMORY {label}: mlx active {mx.get_active_memory() / 1e9:.2f} GB, mlx peak {mx.get_peak_memory() / 1e9:.2f} GB, process peak RSS {rss / 1e9:.2f} GB; swap {swap}')


def load_wav(folder, name):
    pcm, _ = sphn.read(os.path.join(folder, name + '.wav'), sample_rate=RATE)
    return pcm[0]


def quiet(seconds):
    return np.zeros(int(seconds * RATE), dtype=np.float32)


def steps_line(ms):
    a = np.array(ms)
    late, lag = 0.0, 0.0
    for i, m in enumerate(a):  # frames arrive every 80 ms; how far behind it falls
        late = max(late, i * FRAME_MS) + m
        lag = max(lag, late - (i + 1) * FRAME_MS)
    return (f'step ms mean {a.mean():.0f}, median {np.median(a):.0f}, p95 {np.percentile(a, 95):.0f}, max {a.max():.0f}; '
            f'real-time factor {a.mean() / FRAME_MS:.2f} (under 1 keeps up); over 80 ms: {(a > FRAME_MS).mean() * 100:.0f}%; '
            f'furthest behind live speech {lag / 1000:.1f} s')


def spans(loud):
    """Where it made sound, in seconds; gaps under 0.4 s are joined."""
    out = []
    for i, on in enumerate(loud):
        if not on:
            continue
        t = i * FRAME_MS / 1000
        if out and t - out[-1][1] < 0.4:
            out[-1][1] = t + 0.08
        else:
            out.append([t, t + 0.08])
    return ' '.join(f'{a:.1f}-{b:.1f}' for a, b in out) or 'none'


def on_cpu(model):
    """Without a graphics processor: 32-bit sums (MLX has no fast 16-bit ones there), and each big layer's rows shared
    among the processor's cores (MLX uses one core for each stream). The same weights, so the same answers."""
    mx.disable_compile()  # it would need the C++ compiler of MLX's own build
    model.set_dtype(mx.float32)
    cores = [mx.new_stream(mx.cpu) for _ in range(os.cpu_count() or 1)]
    whole = nn.QuantizedLinear.__call__

    def shared(layer, x):
        rows = layer.weight.shape[0]
        if rows * x.shape[-1] < 8e6 or 'bias' in layer:
            return whole(layer, x)
        parts = PARTS.get(id(layer))
        if parts is None:
            at = [rows * i // len(cores) for i in range(len(cores) + 1)]
            parts = PARTS[id(layer)] = [[mx.contiguous(a[b:e]) for a in (layer.weight, layer.scales, layer.biases)] for b, e in zip(at, at[1:])]
            mx.eval(parts)
            layer.weight, layer.scales, layer.biases = mx.zeros((rows, 1)), mx.zeros((1, 1)), mx.zeros((1, 1))
        return mx.concatenate([mx.quantized_matmul(x, *p, group_size=layer.group_size, bits=layer.bits, stream=s) for p, s in zip(parts, cores)], -1)

    nn.QuantizedLinear.__call__ = shared


def build(folder, weights, config):
    t = time.time()
    model = models.Lm(config)
    model.set_dtype(mx.bfloat16)
    if '.q4.' in weights:
        nn.quantize(model, bits=4, group_size=32)
    model.load_weights(os.path.join(folder, weights), strict=True)
    if not mx.metal.is_available():
        on_cpu(model)
    mx.eval(model.parameters())
    say(f'LOAD weights into memory: {time.time() - t:.1f} s')
    memory('after load')
    t = time.time()
    model.warmup()
    say(f'LOAD warm-up (first step): {time.time() - t:.1f} s')
    return model


def talk(folder, wavs, group=''):
    model = build(folder, 'model.q4.safetensors', models.config_v0_1())
    words = sentencepiece.SentencePieceProcessor(os.path.join(folder, 'tokenizer_spm_32k_3.model'))
    hello, tail = 2.5, 6.0  # its own greeting first; then room to answer
    one = lambda name, after=tail: [('quiet', hello), (name, None), ('quiet', after)]
    over = [('quiet', hello), ('story', None), ('quiet', 5.0), ('stop', None), ('quiet', 6.0)]
    asked_after = [('quiet', hello), ('spotify', None), ('quiet', 4.0), ('didit', None), ('quiet', 6.0)]
    groups = {
        'a': [('interrupt', 1, over), ('no-interrupt (the same, nobody breaks in)', 1, [('quiet', hello), ('story', None), ('quiet', 10.0)]), ('capital', 2, one('capital'))],
        'b': [('interrupt', 2, over), ('delete', 1, one('delete')), ('spotify', 2, one('spotify'))],
        'c': [('did-it-open', 1, asked_after), ('sum', 1, one('sum')), ('romeo', 1, one('romeo'))],
        'd': [('spotify', 3, one('spotify')), ('delete', 2, one('delete')), ('only-banana', 1, one('banana')), ('spotify', 4, one('spotify'))],
        'e': [('did-it-open', 2, asked_after), ('delete', 3, one('delete')), ('hello', 2, one('hello'))],
    }
    plays = groups[group] if group else [p for g in groups.values() for p in g]
    mimi = rustymimi.Tokenizer(os.path.join(folder, 'tokenizer-e351c8d8-checkpoint125.safetensors'), num_codebooks=8)
    every = []
    for name, seed, parts in plays:
        if time.time() - START > BUDGET_S:
            say(f'SKIPPED {name} #{seed}: out of time')
            continue
        pcm, marks = [], []
        at = 0
        for what, seconds in parts:
            piece = quiet(seconds) if what == 'quiet' else load_wav(wavs, what)
            if what != 'quiet':
                marks.append((what, at / RATE, (at + len(piece)) / RATE))
            pcm.append(piece)
            at += len(piece)
        pcm = np.concatenate(pcm)
        steps = len(pcm) // FRAME
        mx.random.seed(299792458 + seed)
        for c in model.transformer_cache:
            c.reset()
        mimi.reset()
        gen = models.LmGen(model=model, max_steps=steps + 5, text_sampler=utils.Sampler(), audio_sampler=utils.Sampler(), check=False)
        took, codec, loud, text = [], [], [], []
        for i in range(steps):
            if time.time() - START > BUDGET_S:
                say(f'CUT SHORT at {i * 0.08:.1f} s of this one: out of time')
                break
            t0 = time.perf_counter()
            heard = mx.array(mimi.encode_step(pcm[None, None, i * FRAME:(i + 1) * FRAME])).transpose(0, 2, 1)[:, :, :8]
            t1 = time.perf_counter()
            token = gen.step(heard[0])[0].item()
            audio = gen.last_audio_tokens()
            if audio is not None:
                audio = np.array(audio[:, :, None]).astype(np.uint32)
            t2 = time.perf_counter()
            out = mimi.decode_step(audio) if audio is not None else None
            t3 = time.perf_counter()
            took.append((t3 - t0) * 1000)
            codec.append((t1 - t0 + t3 - t2) * 1000)
            loud.append(out is not None and float(np.sqrt(np.mean(np.square(out)))) > LOUD)
            if token not in (0, 3):
                text.append((i * FRAME_MS / 1000, words.id_to_piece(token).replace('\u2581', ' ')))
        if not took:
            continue
        every += took
        say(f'\n=== {name} #{seed} ({steps * 0.08:.1f} s of audio)')
        say('person: ' + '; '.join(f'"{w}" {a:.1f}-{b:.1f} s' for w, a, b in marks))
        say(f'its sound at (s): {spans(loud)}')
        first = next((i for i, on in enumerate(loud) if on), None)
        say(f'first sound of all: {"never" if first is None else f"{first * 0.08:.2f} s in, plus the step time"}')
        for w, a, b in marks:
            say(f'  its words before "{w}" ends: {"".join(p for t, p in text if t < b).strip()!r}')
            new = next((t for t, _ in text if t >= b), None)
            say(f'  next word after "{w}" ends: {"never" if new is None else f"{new - b:.2f} s later"}')
            talking = [on for i, on in enumerate(loud) if b <= i * 0.08 < b + 3]
            say(f'  share of the next 3 s it was sounding: {100 * np.mean(talking) if talking else 0:.0f}%')
        if marks:
            b = marks[-1][2]
            say(f'  its words after the last request: {"".join(p for t, p in text if t >= b).strip()!r}')
        else:
            say(f'  its words: {"".join(p for _, p in text).strip()!r}')
        say(f'  {steps_line(took)}; codec part {np.mean(codec):.0f} ms')
    if every:
        say(f'\nALL {len(every)} steps: {steps_line(every)}')
    memory('at the end')


def hear(folder, wavs):
    with open(os.path.join(folder, 'config.json')) as f:
        raw = json.load(f)
    delay = raw['stt_config'].get('audio_delay_seconds', 0.5)
    lead = raw['stt_config'].get('audio_silence_prefix_seconds', 0.0)
    config = models.LmConfig.from_config_dict(raw)
    model = build(folder, 'model.safetensors', config)
    words = sentencepiece.SentencePieceProcessor(os.path.join(folder, raw['tokenizer_name']))
    every = []
    for name in ['hello', 'spotify', 'capital', 'story', 'stop', 'delete', 'didit', 'sum', 'banana', 'romeo']:
        said = load_wav(wavs, name)
        pcm = np.concatenate([quiet(lead + 0.5), said, quiet(delay + 1.5)])
        end = lead + 0.5 + len(said) / RATE
        steps = len(pcm) // FRAME
        for c in model.transformer_cache:
            c.reset()
        mimi = rustymimi.Tokenizer(os.path.join(folder, raw['mimi_name']), num_codebooks=config.other_codebooks)
        gen = models.LmGen(model=model, max_steps=steps + 5, text_sampler=utils.Sampler(top_k=25, temp=0), audio_sampler=utils.Sampler(top_k=250, temp=0.8), check=False)
        took, text, last = [], '', 0.0
        for i in range(steps):
            t0 = time.perf_counter()
            heard = mx.array(mimi.encode_step(pcm[None, None, i * FRAME:(i + 1) * FRAME])).transpose(0, 2, 1)[:, :, :config.other_codebooks]
            token = gen.step(heard[0])[0].item()
            took.append((time.perf_counter() - t0) * 1000)
            if token not in (0, 3):
                text += words.id_to_piece(token).replace('\u2581', ' ')
                last = i * 0.08
        every += took
        say(f'HEARD {name}: {text.strip()!r}; last word {last - end:+.2f} s from the end of the speech')
    say(f'ALL {len(every)} steps: {steps_line(every)}')
    memory('at the end')


if __name__ == '__main__':
    say(f'mlx {mx.__version__}, device {mx.default_device()}')
    if mx.metal.is_available():
        say('metal', mx.metal.device_info())
    {'talk': talk, 'hear': hear}[sys.argv[1]](*sys.argv[2:])
