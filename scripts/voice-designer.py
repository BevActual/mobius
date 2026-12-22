#!/usr/bin/env python3
"""Qwen3-TTS VoiceDesign (Apache-2.0) as ONNX graphs a small program can run on a CPU, weights in 4 bits.

voice-designer.py <model dir> <out dir>   (needs torch, onnx, onnxscript, safetensors and qwen-tts; the Voice workflow pins them)

- design-text.onnx: `ids` [1, S] -> `embeds` [1, S, 2048], the words as the speaker model takes them. Used once.
- design-speaker.onnx: `text` [1, S, 2048] + `codes` [1, S, N] (rows of one table of sound codes; the last row is
  nothing) -> `logits` [1, 3072] and `hidden` [1, 1, 2048] of the last place, with its cache.
- design-detail.onnx: `hidden` [1, H, 2048] (H 1 or 0) then `codes` [1, C] -> `logits` [2048] of head `head`, with its cache.
- design-sound.onnx: `codes` [1, 16, T] -> `sound` [1, 1, 1920 T] at 24 kHz, its weights in 8 bits.
- design-tokenizer.json: the word list, in the shape crates/mobius-voice/src/nano.rs reads.

Every weight comes from the model as published; nothing is trained here. crates/mobius-voice/src/design.rs runs them.
"""
import json, os, sys
import numpy as np, onnx, torch
from onnx import helper as h, TensorProto as T, numpy_helper as nh
from safetensors import safe_open
src, out = sys.argv[1:3]
BLOCK = 32
W = safe_open(f'{src}/model.safetensors', 'pt')
get = lambda k: W.get_tensor(k).float().numpy()
HD = 128; ROPE = 1e6

def pack(w):  # rows x cols -> (rows, blocks, BLOCK/2) in 4 bits around 8, and a scale a block
    r, c = w.shape; assert c % BLOCK == 0
    b = w.reshape(r, c // BLOCK, BLOCK); at = np.abs(b).argmax(-1)[..., None]
    s = np.take_along_axis(b, at, -1) / -8; s = np.where(s == 0, 1, s)
    q = np.clip(np.rint(b / s) + 8, 0, 15).astype(np.uint8)
    return q[..., ::2] | q[..., 1::2] << 4, s[..., 0].astype(np.float32)

class G:
    def __init__(s): s.n, s.i, s.k = [], [], 0
    def init(s, name, a): s.i.append(nh.from_array(np.ascontiguousarray(a), name)); return name
    def op(s, kind, ins, outs=None, domain='', **a):
        s.k += 1; outs = outs or [f'{kind}_{s.k}']; s.n.append(h.make_node(kind, ins, outs, name=f'n{s.k}', domain=domain, **a)); return outs[0]
    def linear(s, x, w, bias=None):
        q, sc = pack(w); n = f'w{s.k}'
        y = s.op('MatMulNBits', [x, s.init(n + 'q', q), s.init(n + 's', sc.reshape(-1))], domain='com.microsoft', K=w.shape[1], N=w.shape[0], bits=4, block_size=BLOCK, accuracy_level=4)
        return y if bias is None else s.op('Add', [y, s.init(n + 'b', bias)])
    def table(s, ids, w):  # rows of w, kept in 4 bits
        q, sc = pack(w); n = f't{s.k}'
        s.i.append(h.make_tensor(n + 'q', T.UINT4, w.shape, q.reshape(-1).tobytes(), raw=True))
        z = h.make_tensor(n + 'z', T.UINT4, sc.shape, np.full((sc.size + 1) // 2, 0x88, np.uint8).tobytes(), raw=True); s.i.append(z)
        return s.op('GatherBlockQuantized', [n + 'q', ids, s.init(n + 's', sc), n + 'z'], domain='com.microsoft', block_size=BLOCK, gather_axis=0, quantize_axis=1)
    def rms(s, x, w): return s.op('SimplifiedLayerNormalization', [x, s.init(f'n{s.k}w', w)], axis=-1, epsilon=1e-6, stash_type=1)
    def body(s, x, pre, layers, length):
        m = np.arange(length)[:, None] * (1 / ROPE ** (np.arange(0, HD, 2) / HD))[None]
        s.init('cos', np.cos(m).astype(np.float32)); s.init('sin', np.sin(m).astype(np.float32))
        s.init('heads', np.array([0, 0, -1, HD])); s.init('flat', np.array([0, 0, -1]))
        # How long everything is so far: the cache and what is new.
        total = s.op('Add', [s.op('Shape', ['past_k0'], start=2, end=3), s.op('Shape', [x], start=1, end=2)])
        last = s.op('Cast', [s.op('Sub', [total, s.init('one', np.array([1]))])], to=T.INT32); total = s.op('Cast', [s.op('Squeeze', [total])], to=T.INT32)
        for l in range(layers):
            p = f'{pre}.layers.{l}.'; g = lambda k: get(p + k + '.weight')
            y = s.rms(x, g('input_layernorm')); qkv = [s.linear(y, g(f'self_attn.{n}_proj')) for n in 'qkv']
            for i, n in enumerate('qk'): qkv[i] = s.op('Reshape', [s.rms(s.op('Reshape', [qkv[i], 'heads']), g(f'self_attn.{n}_norm')), 'flat'])
            y = s.op('GroupQueryAttention', qkv + [f'past_k{l}', f'past_v{l}', last, total, 'cos', 'sin'], [f'att{l}', f'now_k{l}', f'now_v{l}'], domain='com.microsoft', num_heads=16, kv_num_heads=8, do_rotary=1, rotary_interleaved=0)
            x = s.op('Add', [x, s.linear(y, g('self_attn.o_proj'))])
            y = s.rms(x, g('post_attention_layernorm')); a = s.linear(y, g('mlp.gate_proj')); a = s.op('Mul', [a, s.op('Sigmoid', [a])])
            x = s.op('Add', [x, s.linear(s.op('Mul', [a, s.linear(y, g('mlp.up_proj'))]), g('mlp.down_proj'))])
        x = s.rms(x, get(pre + '.norm.weight'))
        return s.op('Gather', [x, s.init('end', np.array([-1]))], axis=1)
    def save(s, name, ins, outs, layers=0):
        f = T.FLOAT; cache = lambda w, d: [h.make_tensor_value_info(f'{w}_{c}{l}', f, [1, 8, d, HD]) for l in range(layers) for c in 'kv']
        g = h.make_graph(s.n, name, [h.make_tensor_value_info(*i) for i in ins] + cache('past', 'P'), [h.make_tensor_value_info(*o) for o in outs] + cache('now', 'A'), s.i)
        m = h.make_model(g, opset_imports=[h.make_opsetid('', 21), h.make_opsetid('com.microsoft', 1)], ir_version=10)
        path = f'{out}/{name}.onnx'; onnx.save(m, path); print(name, os.path.getsize(path) >> 20, 'MB', flush=True)

os.makedirs(out, exist_ok=True)
P = 'talker.code_predictor'
# One table of every sound code: the first book (3072), then the 15 detail books (2048 each), then nothing.
book = np.concatenate([get('talker.model.codec_embedding.weight')] + [get(f'{P}.model.codec_embedding.{i}.weight') for i in range(15)] + [np.zeros((1, 2048), np.float32)])
def text():
    g = G(); x = g.table('ids', get('talker.model.text_embedding.weight')); t = 'talker.text_projection.linear_fc'
    x = g.linear(x, get(t + '1.weight'), get(t + '1.bias')); x = g.op('Mul', [x, g.op('Sigmoid', [x])]); x = g.linear(x, get(t + '2.weight'), get(t + '2.bias')); g.op('Identity', [x], ['embeds'])
    g.save('design-text', [('ids', T.INT64, [1, 'S'])], [('embeds', T.FLOAT, [1, 'S', 2048])])
def speaker():
    g = G(); c = g.op('ReduceSum', [g.table('codes', book), g.init('two', np.array([2]))], keepdims=0); x = g.body(g.op('Add', ['text', c]), 'talker.model', 28, 1024)
    g.op('Identity', [x], ['hidden']); g.op('Reshape', [g.linear(x, get('talker.codec_head.weight')), g.init('row', np.array([1, -1]))], ['logits'])
    g.save('design-speaker', [('text', T.FLOAT, [1, 'S', 2048]), ('codes', T.INT64, [1, 'S', 'N'])], [('logits', T.FLOAT, [1, 3072]), ('hidden', T.FLOAT, [1, 1, 2048])], 28)
def detail():
    g = G(); x = g.op('Concat', ['hidden', g.table('codes', book)], axis=1); x = g.linear(x, get(P + '.small_to_mtp_projection.weight'), get(P + '.small_to_mtp_projection.bias'))
    x = g.body(x, P + '.model', 5, 32); heads = np.stack([get(f'{P}.lm_head.{i}.weight') for i in range(15)]).astype(np.float16)
    w = g.op('Cast', [g.op('Gather', [g.init('all', heads), 'head'], axis=0)], to=T.FLOAT); g.op('Reshape', [g.op('MatMul', [w, g.op('Reshape', [x, g.init('col', np.array([-1, 1]))])]), g.init('row', np.array([-1]))], ['logits'])
    g.save('design-detail', [('hidden', T.FLOAT, [1, 'H', 2048]), ('codes', T.INT64, [1, 'C']), ('head', T.INT64, [])], [('logits', T.FLOAT, [2048])], 5)

def sound():
    from qwen_tts.core.tokenizer_12hz.modeling_qwen3_tts_tokenizer_v2 import Qwen3TTSTokenizerV2Model
    decoder = Qwen3TTSTokenizerV2Model.from_pretrained(f'{src}/speech_tokenizer', attn_implementation='eager').eval().decoder
    class Decode(torch.nn.Module):
        def __init__(self): super().__init__(); self.decoder = decoder
        def forward(self, codes): return self.decoder(codes)
    raw = f'{out}/sound-full.onnx'; example = torch.randint(0, 2048, (1, 16, 60))
    p = torch.onnx.export(Decode(), (example,), dynamo=True, dynamic_shapes={'codes': {2: torch.export.Dim('T', min=2, max=400)}}, input_names=['codes'], output_names=['sound'], opset_version=18)
    p.optimize(); p.save(raw); m = onnx.load(raw); os.remove(raw); g = m.graph; used = {}
    for n in g.node:
        for i, x in enumerate(n.input): used.setdefault(x, []).append((n, i))
    kept, first = [], []
    for t in g.initializer:
        a = nh.to_array(t); users = used.get(t.name, [])
        if a.dtype != np.float32 or a.size < 10_000: kept.append(t)
        elif all(n.op_type in ('Conv', 'ConvTranspose', 'MatMul') and i == 1 for n, i in users):
            # 8 bits and a scale for each channel out.
            n = users[0][0]; group = next((x.i for x in n.attribute if x.name == 'group'), 1)
            axis = a.ndim - 1 if n.op_type == 'MatMul' else 1 if n.op_type == 'ConvTranspose' and group == 1 else 0
            s = np.maximum(np.abs(a).max(tuple(i for i in range(a.ndim) if i != axis)), 1e-9) / 127; shape = [1] * a.ndim; shape[axis] = -1
            kept += [nh.from_array(np.clip(np.rint(a / s.reshape(shape)), -127, 127).astype(np.int8), t.name + '_q'), nh.from_array(s.astype(np.float32), t.name + '_s')]
            first.append(h.make_node('DequantizeLinear', [t.name + '_q', t.name + '_s'], [t.name], axis=axis))
        else:
            kept.append(nh.from_array(a.astype(np.float16), t.name + '_h')); first.append(h.make_node('Cast', [t.name + '_h'], [t.name], to=T.FLOAT))
    nodes = first + list(g.node); del g.initializer[:]; g.initializer.extend(kept); del g.node[:]; g.node.extend(nodes)
    path = f'{out}/design-sound.onnx'; onnx.save(m, path); print('design-sound', os.path.getsize(path) >> 20, 'MB', flush=True)

def tokenizer():
    merges = [m for m in open(f'{src}/merges.txt', encoding='utf8').read().split('\n') if m and not m.startswith('#version')]
    marks = json.load(open(f'{src}/tokenizer_config.json'))['added_tokens_decoder']
    words = {'qwen': True, 'model': {'vocab': json.load(open(f'{src}/vocab.json', encoding='utf8')), 'merges': merges}, 'added_tokens': [{'content': m['content'], 'id': int(i)} for i, m in marks.items()], 'post_processor': {}}
    json.dump(words, open(f'{out}/design-tokenizer.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))

for part in (text, speaker, detail, sound, tokenizer): part()
