"""Makes Chatterbox Nano's published graphs smaller and quicker, with the same sound.

    python3 scripts/voice-nano-parts.py <folder with the original onnx/*.onnx> <out folder>

The originals are owensong/chatterbox-nano-ONNX (MIT). Out come seven files:

- nano-embeddings.f16: the word and speech embeddings as one plain table, so Mobius reads the few rows a line needs from
  the disk and never loads the other 87 MB.
- nano-language.onnx: the language model, told to multiply in whole numbers (accuracy level 4): the same weights, about
  a third less time a token.
- nano-before.onnx, nano-step.onnx, nano-after.onnx: the decoder in three. onnxruntime's loading grows faster than a
  graph does, so three load in a quarter of the time. The original holds the step from noise to sound twice, once for
  each move; here it is one graph, told which move it is on, and equal weights are kept once.
- nano-step-quick.onnx: nano-step.onnx, told what it saw of the voice's own five seconds before, so it does them once
  and not for every line. Its weights are nano-step.onnx's.
- nano-weights.bin: the weights of those graphs, beside them. onnxruntime then maps them from the disk instead of keeping
  its own copy, so the computer can take that memory back whenever something else needs it.
"""

import hashlib
import re
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper
from onnx import numpy_helper as nh

# The decoder's own names at the two places it is cut, and what the step needs besides the draft.
DRAFT = "/ScatterND_output_0"
FIRST = "/Add_3_output_0"
PICTURE = "/Cast_12_output_0"
PROMPT = "/Gather_3_output_0"
GUIDES = [
    "/Expand_8_output_0",
    "/Transpose_1_output_0",
    "/Transpose_2_output_0",
    "/down_blocks.0.0/block1/Cast_output_0",
    "/down_blocks.0.1.0/attn1/Reshape_output_0",
    "/down_blocks.0.1.0/attn1/Unsqueeze_2_output_0",
]
NAMES = {DRAFT: "draft", PICTURE: "picture", PROMPT: "prompt_length", **{g: f"guide_{i}" for i, g in enumerate(GUIDES)}}
# The table of positions reaches 5000 either way. Nano reads at most 5 s of prompt and 20 s of speech, 1256 positions
# after doubling.
REACH = 1400
# Numbers a frame has inside the step.
WIDE = 256


def share(graph):
    """Keeps one copy of equal weights."""
    seen, same, kept = {}, {}, []
    for t in graph.initializer:
        key = (t.data_type, tuple(t.dims), hashlib.sha256(nh.to_array(t).tobytes()).hexdigest())
        if key in seen:
            same[t.name] = seen[key]
        else:
            seen[key] = t.name
            kept.append(t)

    def follow(g):
        for n in g.node:
            for i, x in enumerate(n.input):
                n.input[i] = same.get(x, x)
            for a in n.attribute:
                if a.type == onnx.AttributeProto.GRAPH:
                    follow(a.g)

    follow(graph)
    del graph.initializer[:]
    graph.initializer.extend(kept)


def shorten_positions(graph):
    """Cuts the table of positions to what a line can use."""
    weights = {t.name: t for t in graph.initializer}
    tables = [t for t in graph.initializer if list(t.dims) == [1, 9999, 512]]
    middles = [n for n in graph.node if any(i in weights and weights[i].dims == [] and nh.to_array(weights[i]) == 4999 for i in n.input)]
    assert len(tables) == 1 and middles and all("pos_enc" in n.name for n in middles), "the position table is not where it was"
    tables[0].CopyFrom(nh.from_array(nh.to_array(tables[0])[:, 5000 - REACH : 4999 + REACH].copy(), tables[0].name))
    for n in middles:
        for i, x in enumerate(n.input):
            if x in weights and weights[x].dims == [] and nh.to_array(weights[x]) == 4999:
                n.input[i] = "middle_position"
    graph.initializer.append(nh.from_array(np.array(REACH - 1, np.int64), "middle_position"))


def part(model, ins, outs, nodes=(), weights=(), extra=()):
    """The piece of `model` between `ins` and `outs`."""
    g = model.graph
    known = {v.name: v for v in [*g.value_info, *g.input, *g.output]}
    need, keep = set(outs), []
    for n in reversed(g.node):
        if any(o in need and o not in ins for o in n.output):
            keep.append(n)
            need.update(n.input)
            for a in n.attribute:
                if a.type == onnx.AttributeProto.GRAPH:
                    need.update(i for z in a.g.node for i in z.input)

    def info(name):
        v = onnx.ValueInfoProto()
        v.CopyFrom(known[name])
        for i, d in enumerate(v.type.tensor_type.shape.dim):
            if not d.dim_value:
                d.dim_param = f"{names.get(name, name)}_{i}"
        v.name = names.get(name, name)
        return v

    names = {k: v for k, v in NAMES.items() if k in ins or k in outs}
    if outs == [FIRST]:
        names[FIRST] = "moved"
    made = [*nodes]
    for n in reversed(keep):
        c = onnx.NodeProto()
        c.CopyFrom(n)
        for ends in (c.input, c.output):
            for i, x in enumerate(ends):
                ends[i] = names.get(x, x)
        made.append(c)
    given = [info(v.name) for v in g.input if v.name in need] + [info(i) for i in ins] + list(extra)
    made = helper.make_graph(made, "nano", given, [info(o) for o in outs], [t for t in g.initializer if t.name in need] + list(weights))
    out = helper.make_model(made, opset_imports=model.opset_import, ir_version=model.ir_version)
    out.functions.extend(model.functions)
    return out


def decoder(model):
    g = model.graph
    share(g)
    shorten_positions(g)
    # Noise drawn from a fixed start, so a line sounds the same each time.
    for i, n in enumerate(n for n in g.node if n.op_type.startswith("Random")):
        if not any(a.name == "seed" for a in n.attribute):
            n.attribute.append(helper.make_attribute("seed", float(7 + i)))
    before = part(model, [], [DRAFT, *GUIDES, PROMPT])
    after = part(model, [PICTURE, PROMPT], ["waveform"])
    # What tells the two moves apart is one vector a block: here both are kept, and `move` picks.
    weights = {t.name: t for t in g.initializer}
    nodes, both = [], []
    for name in list(weights):
        found = re.fullmatch(r"/((?:down|mid|up)_blocks\.[\d.]+0)/Unsqueeze_output_0", name)
        if found:
            second = weights[f"/{found[1]}_1/Unsqueeze_output_0"]
            both.append(nh.from_array(np.concatenate([nh.to_array(weights[name]), nh.to_array(second)]), f"{name}_both"))
            nodes.append(helper.make_node("Gather", [f"{name}_both", "move"], [name], axis=0))
    assert len(nodes) == 14, f"{len(nodes)} blocks know the time, not 14"
    told = {n.output[0] for n in nodes}
    kept = [t for t in g.initializer if t.name not in told]
    del g.initializer[:]
    g.initializer.extend(kept)
    step = part(model, [DRAFT, *GUIDES], [FIRST], nodes, both, [helper.make_tensor_value_info("move", TensorProto.INT64, [1])])
    return before, step, after


def remember(step):
    """The step, able to keep what it saw of the first `keep` frames (the voice's own seconds) and to start after them.

    A block looks at the frames before the line in two ways only: attention, over all of them, and convolutions, which
    see the two frames before. So what attention reads (`seen_*`) and those two frames (`tail_*`) come in, and go out as
    `see_*` and `left_*` when they are asked for. With nothing given to remember, it is the step as it was."""
    model = onnx.ModelProto()
    model.CopyFrom(step)
    g = model.graph
    made_by = {o: n for n in g.node for o in n.output}
    weights = {t.name: t for t in g.initializer}
    looks = {}
    for n in g.node:
        if n.op_type == "MultiHeadAttention":
            key, value = made_by[n.input[1]], made_by[n.input[2]]
            assert key.input[0] == value.input[0], "keys and values come from different places"
            looks[key.input[0]] = len(looks)
            # The mask lets every frame through (one line at a time has no padding).
            del n.input[3:]
    readers = {id(made_by[n.input[i]]) for n in g.node if n.op_type == "MultiHeadAttention" for i in (1, 2)}
    nodes, given, asked, tails = [], [], [], 0
    ready = set()
    for n in g.node:
        if id(n) in readers:
            x = n.input[0]
            i = looks[x]
            if i not in ready:
                ready.add(i)
                nodes += [
                    helper.make_node("Cast", [f"seen_{i}"], [f"seen_{i}_whole"], to=TensorProto.FLOAT),
                    helper.make_node("Concat", [f"seen_{i}_whole", x], [f"seen_{i}_all"], axis=1),
                    helper.make_node("Slice", [x, "from_start", "keep", "along_1"], [f"see_{i}_whole"]),
                    helper.make_node("Cast", [f"see_{i}_whole"], [f"see_{i}"], to=TensorProto.FLOAT16),
                ]
                given.append(helper.make_tensor_value_info(f"seen_{i}", TensorProto.FLOAT16, [1, f"seen_{i}_1", WIDE]))
                asked.append(helper.make_tensor_value_info(f"see_{i}", TensorProto.FLOAT16, [1, f"see_{i}_1", WIDE]))
            n.input[0] = f"seen_{i}_all"
        if n.op_type == "Conv" and (pads := next(a for a in n.attribute if a.name == "pads")).ints != [0, 0]:
            assert list(pads.ints) == [2, 0], "a convolution looks ahead"
            pads.ints[:] = [0, 0]
            i, x, wide = tails, n.input[0], weights[n.input[1]].dims[1]
            tails += 1
            nodes += [
                helper.make_node("Concat", [f"tail_{i}", x], [f"tail_{i}_all"], axis=2),
                helper.make_node("Slice", [f"tail_{i}_all", "keep", "keep_and_2", "along_2"], [f"left_{i}"]),
            ]
            given.append(helper.make_tensor_value_info(f"tail_{i}", TensorProto.FLOAT, [1, wide, 2]))
            asked.append(helper.make_tensor_value_info(f"left_{i}", TensorProto.FLOAT, [1, wide, 2]))
            n.input[0] = f"tail_{i}_all"
        nodes.append(n)
    assert (len(looks), tails) == (56, 31), f"{len(looks)} attentions and {tails} convolutions, not 56 and 31"
    nodes.insert(0, helper.make_node("Add", ["keep", "along_2"], ["keep_and_2"]))
    g.initializer.extend(nh.from_array(np.array([v], np.int64), k) for k, v in (("from_start", 0), ("along_1", 1), ("along_2", 2)))
    g.input.extend([*given, helper.make_tensor_value_info("keep", TensorProto.INT64, [1])])
    g.output.extend(asked)
    # What only made the mask goes.
    need, kept = {o.name for o in g.output}, []
    for n in reversed(nodes):
        if any(o in need for o in n.output):
            kept.append(n)
            need.update(n.input)
    kept.reverse()
    held = [t for t in g.initializer if t.name in need]
    ins = [i for i in g.input if i.name in need]
    out = helper.make_graph(kept, "nano", ins, list(g.output), held)
    out = helper.make_model(out, opset_imports=model.opset_import, ir_version=model.ir_version)
    out.functions.extend(model.functions)
    return out


class Weights:
    """One file of weights that several graphs point into."""

    # Smaller ones stay in their graph. Windows maps from multiples of 64 kB, Linux and macOS from pages; the padding
    # is only worth it for big ones.
    LEAST, BIG = 4096, 1 << 18

    def __init__(self, path):
        self.path, self.file = path, path.open("wb")

    def save(self, model, path):
        for t in model.graph.initializer:
            raw = nh.to_array(t).tobytes() if not t.raw_data else t.raw_data
            if len(raw) < self.LEAST:
                continue
            step = 65536 if len(raw) >= self.BIG else 4096
            self.file.write(b"\0" * (-self.file.tell() % step))
            at = self.file.tell()
            self.file.write(raw)
            for field in ("raw_data", "float_data", "int32_data", "int64_data"):
                t.ClearField(field)
            t.data_location = TensorProto.EXTERNAL
            del t.external_data[:]
            for key, value in (("location", self.path.name), ("offset", at), ("length", len(raw))):
                t.external_data.add(key=key, value=str(value))
        onnx.save(model, path)

    def point(self, model, like, path):
        """Saves `model` with its weights where those of `like`, saved already, are."""
        saved = {t.name: t for t in like.graph.initializer}
        for t in model.graph.initializer:
            if t.name in saved:
                t.CopyFrom(saved[t.name])
        onnx.save(model, path)


def main():
    given, out = Path(sys.argv[1]) / "onnx", Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)

    table = {t.name: nh.to_array(t) for t in onnx.load(given / "embed_tokens_fp16.onnx").graph.initializer}
    text, speech = table["text_emb.weight"], table["speech_emb.weight"]
    assert text.dtype == speech.dtype == np.float16 and text.shape == (50276, 768) and speech.shape == (6563, 768)
    (out / "nano-embeddings.f16").write_bytes(text.astype("<f2").tobytes() + speech.astype("<f2").tobytes())

    weights = Weights(out / "nano-weights.bin")
    language = onnx.load(given / "language_model_q4f16.onnx")
    for n in language.graph.node:
        if n.op_type == "MatMulNBits":
            for a in [a for a in n.attribute if a.name == "accuracy_level"]:
                n.attribute.remove(a)
            n.attribute.append(helper.make_attribute("accuracy_level", 4))
    weights.save(language, out / "nano-language.onnx")

    before, step, after = decoder(onnx.load(given / "conditional_decoder_q4.onnx"))
    quick = remember(step)
    for name, graph in (("before", before), ("step", step), ("after", after)):
        weights.save(graph, out / f"nano-{name}.onnx")
    weights.point(quick, step, out / "nano-step-quick.onnx")
    weights.file.close()
    for f in sorted(out.glob("nano-*")):
        print(f.name, f.stat().st_size)


main()
